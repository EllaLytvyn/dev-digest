import type {
  Skill,
  SkillCreate,
  SkillImportPreview,
  SkillImportRequest,
  SkillStats,
  SkillUpdate,
  SkillVersion,
} from '@devdigest/shared';
import { FindingCategory } from '@devdigest/shared';
import type { Tokenizer } from '../../adapters/tokenizer/index.js';
import { ArchiveError, type ArchiveReader } from '../../adapters/archive/index.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import type { SkillRow, SkillsRepository } from './repository.js';
import { ARCHIVE_LIMITS, INITIAL_VERSION_MESSAGE, STATS_WINDOW_DAYS } from './constants.js';
import {
  SkillImportError,
  baseName,
  decodeText,
  decodeUpload,
  ignoredEntries,
  parseSkillMarkdown,
  pickCoreEntry,
  ratio,
  restoredMessage,
  toSkillDto,
  toSkillVersionDto,
  uploadKind,
} from './helpers.js';

export interface SkillsServiceDeps {
  repo: SkillsRepository;
  archive: ArchiveReader;
  tokenizer: Tokenizer;
}

/**
 * M2 — skills: CRUD with body versioning, computed counters/stats and the
 * import preview. A skill is text only — nothing here executes anything.
 * Narrow deps (INSIGHTS "New services get narrow deps, not the Container").
 */
export class SkillsService {
  constructor(private deps: SkillsServiceDeps) {}

  /** All skills with agent_count, pull_rate and accept_rate (3 GROUP BY queries, no N+1). */
  async list(workspaceId: string): Promise<Skill[]> {
    const { repo } = this.deps;
    const [rows, agents, pulls, decisions] = await Promise.all([
      repo.list(workspaceId),
      repo.agentCounts(workspaceId),
      repo.pullCounts(workspaceId),
      repo.decisionCounts(workspaceId),
    ]);
    return rows.map((row) => {
      const pull = pulls.get(row.id);
      const decided = decisions.get(row.id);
      return toSkillDto(row, {
        agent_count: agents.get(row.id) ?? 0,
        pull_rate: pull ? ratio(pull.injected, pull.total) : null,
        accept_rate: decided ? ratio(decided.accepted, decided.accepted + decided.dismissed) : null,
      });
    });
  }

  async get(workspaceId: string, id: string): Promise<Skill> {
    return this.detail(await this.mustGet(workspaceId, id));
  }

  async create(workspaceId: string, input: SkillCreate): Promise<Skill> {
    const source = input.source ?? 'manual';
    const row = await this.deps.repo.insert({
      workspaceId,
      name: input.name,
      description: input.description,
      type: input.type,
      source,
      body: input.body,
      // D3: a hand-written skill starts enabled, an import is vetted first, an
      // extracted one is off unless the user switched it on in the create dialog.
      enabled: source === 'extracted' ? (input.enabled ?? false) : source === 'manual',
      evidenceFiles: source === 'extracted' ? (input.evidence_files ?? null) : null,
      versionMessage: input.version_message || INITIAL_VERSION_MESSAGE[source],
    });
    return this.detail(row);
  }

  async update(workspaceId: string, id: string, patch: SkillUpdate): Promise<Skill> {
    const row = await this.deps.repo.update(workspaceId, id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      versionMessage: patch.version_message || null,
    });
    if (!row) throw new NotFoundError('Skill not found');
    return this.detail(row);
  }

  async delete(workspaceId: string, id: string): Promise<void> {
    const ok = await this.deps.repo.deleteById(workspaceId, id);
    if (!ok) throw new NotFoundError('Skill not found');
  }

  async listVersions(workspaceId: string, id: string): Promise<SkillVersion[]> {
    await this.mustGet(workspaceId, id);
    const rows = await this.deps.repo.listVersions(id);
    return rows.map(toSkillVersionDto);
  }

  async restore(workspaceId: string, id: string, version: number): Promise<Skill> {
    const result = await this.deps.repo.restore(workspaceId, id, version, restoredMessage(version));
    switch (result.kind) {
      case 'skill_not_found':
        throw new NotFoundError('Skill not found');
      case 'version_not_found':
        throw new NotFoundError(`Version ${version} not found`);
      case 'is_current':
        throw new ValidationError(`v${version} is already the current version`);
      case 'ok':
        return this.detail(result.row);
    }
  }

  async stats(workspaceId: string, id: string): Promise<SkillStats> {
    await this.mustGet(workspaceId, id);
    const raw = await this.deps.repo.stats(workspaceId, id);
    const findingsByCategory = Object.fromEntries(
      FindingCategory.options.map((c) => [c, raw.byCategory.get(c) ?? 0]),
    ) as SkillStats['findings_by_category'];
    return {
      window_days: STATS_WINDOW_DAYS,
      agents: raw.agents,
      pull_rate: ratio(raw.injected, raw.total),
      accept_rate: ratio(raw.accepted, raw.accepted + raw.dismissed),
      findings: raw.findings,
      findings_by_category: findingsByCategory,
    };
  }

  /**
   * Parse an uploaded .md / .markdown / .zip into skill fields. Saves nothing.
   * From a zip only the core entry is inflated; the rest is listed by name.
   */
  previewImport(req: SkillImportRequest): SkillImportPreview {
    try {
      return this.parseUpload(req);
    } catch (err) {
      if (err instanceof SkillImportError || err instanceof ArchiveError) {
        throw new ValidationError(err.message);
      }
      throw err;
    }
  }

  // ------------------------------------------------------------------ private

  private parseUpload(req: SkillImportRequest): SkillImportPreview {
    const kind = uploadKind(req.filename);
    if (!kind) {
      throw new SkillImportError('Unsupported file type — upload a .md, .markdown or .zip file');
    }
    const bytes = decodeUpload(req.content_base64);

    if (kind === 'markdown') {
      const file = baseName(req.filename);
      const parsed = parseSkillMarkdown(decodeText(bytes), file);
      return { ...parsed, core_file: file, ignored_files: [] };
    }

    const { archive } = this.deps;
    if (!archive.isZip(bytes)) throw new SkillImportError('Not a .zip archive');
    const { names } = archive.readZip(bytes, () => false, ARCHIVE_LIMITS);
    const core = pickCoreEntry(names);
    if (!core) {
      throw new SkillImportError(
        'Archive must contain one SKILL.md (or exactly one .md file) to use as the skill',
      );
    }
    const { files } = archive.readZip(bytes, (name) => name === core, ARCHIVE_LIMITS);
    const coreBytes = files[core];
    if (!coreBytes) throw new SkillImportError('Could not read the skill file from the archive');
    const parsed = parseSkillMarkdown(decodeText(coreBytes), core);
    return { ...parsed, core_file: core, ignored_files: ignoredEntries(names, core) };
  }

  private async mustGet(workspaceId: string, id: string): Promise<SkillRow> {
    const row = await this.deps.repo.getById(workspaceId, id);
    if (!row) throw new NotFoundError('Skill not found');
    return row;
  }

  /** A single skill as the editor sees it: + token count of the saved body. */
  private detail(row: SkillRow): Skill {
    return toSkillDto(row, { body_tokens: this.deps.tokenizer.count(row.body) });
  }
}
