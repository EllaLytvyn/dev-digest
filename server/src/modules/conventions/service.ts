import type {
  ConventionCandidate,
  ConventionPatch,
  ConventionSkillDraft,
  ConventionSkillDraftRequest,
  ConventionsExtractResult,
  ConventionsView,
  FeatureModelChoice,
  LLMProvider,
  Provider,
} from '@devdigest/shared';
import type { RepoRow } from '../../db/rows.js';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { wrapUntrusted } from '../../platform/prompt.js';
import type { RepoIntel } from '../repo-intel/types.js';
import type { ConventionsRepository } from './repository.js';
import { ConventionExtraction } from './schema.js';
import {
  EXTRACTION_MAX_RETRIES,
  EXTRACTION_SCHEMA_NAME,
  MAX_CONFIG_CHARS,
  MAX_SAMPLE_CHARS,
  SAMPLE_FILES,
} from './constants.js';
import { buildSkillDraft, clip, locateSnippet, pathLabel, selectNew, toCandidateDto, toScanDto, verifyCandidates } from './helpers.js';

export interface ConventionsServiceDeps {
  repo: ConventionsRepository;
  repos: { getRepo(workspaceId: string, repoId: string): Promise<RepoRow | undefined> };
  repoIntel: Pick<RepoIntel, 'getConventionSamples'>;
  /** Config files of a clone, found by code. */
  findConfigs: (clonePath: string) => Promise<string[]>;
  /** Contained read: null for anything missing or outside the clone. */
  readFile: (clonePath: string, path: string) => Promise<string | null>;
  headSha: (repo: { owner: string; name: string }) => Promise<string>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  llm: (provider: Provider) => Promise<LLMProvider>;
  systemPrompt: () => Promise<string>;
}

interface InputFile {
  path: string;
  content: string;
  maxChars: number;
}

/**
 * Conventions Extractor: code picks the files, ONE model call proposes rules, code
 * verifies every piece of evidence, the user decides what becomes a skill.
 */
export class ConventionsService {
  /** Repos being scanned now — a second click must not pay for a second model call. */
  private scanning = new Set<string>();

  constructor(private deps: ConventionsServiceDeps) {}

  async view(workspaceId: string, repoId: string): Promise<ConventionsView> {
    const repo = await this.mustGetRepo(workspaceId, repoId);
    const rows = await this.deps.repo.list(workspaceId, repoId);
    return { candidates: rows.map(toCandidateDto), scan: toScanDto(repo) };
  }

  async extract(workspaceId: string, repoId: string): Promise<ConventionsExtractResult> {
    const repo = await this.mustGetRepo(workspaceId, repoId);
    if (this.scanning.has(repoId)) {
      throw new AppError('scan_in_progress', 'A scan of this repository is already running', 409);
    }
    this.scanning.add(repoId);
    try {
      return await this.scan(workspaceId, repo);
    } finally {
      this.scanning.delete(repoId);
    }
  }

  async update(workspaceId: string, id: string, patch: ConventionPatch): Promise<ConventionCandidate> {
    const evidence =
      patch.evidence_snippet !== undefined
        ? await this.locateEvidence(workspaceId, id, patch.evidence_snippet)
        : undefined;
    const row = await this.deps.repo.update(workspaceId, id, {
      ...(evidence ? { evidence } : {}),
      ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
      ...(patch.decision !== undefined
        ? { accepted: patch.decision === 'accepted', rejected: patch.decision === 'rejected' }
        : {}),
    });
    if (!row) throw new NotFoundError('Convention not found');
    return toCandidateDto(row);
  }

  /** Accepted candidates only, whatever ids the client asks for. Saves nothing. */
  async skillDraft(
    workspaceId: string,
    repoId: string,
    req: ConventionSkillDraftRequest,
  ): Promise<ConventionSkillDraft> {
    const repo = await this.mustGetRepo(workspaceId, repoId);
    const wanted = req.ids ? new Set(req.ids) : null;
    const rows = (await this.deps.repo.list(workspaceId, repoId)).filter(
      (r) => r.accepted && (!wanted || wanted.has(r.id)),
    );
    if (rows.length === 0) throw new ValidationError('Accept at least one convention first');
    return buildSkillDraft(rows, repo.fullName);
  }

  // ------------------------------------------------------------------ private

  /** An edited snippet is still evidence: it must be real code of the same file. */
  private async locateEvidence(workspaceId: string, id: string, snippet: string) {
    const row = await this.deps.repo.getById(workspaceId, id);
    if (!row?.repoId || !row.evidencePath) throw new NotFoundError('Convention not found');
    const repo = await this.mustGetRepo(workspaceId, row.repoId);
    const content = repo.clonePath ? await this.deps.readFile(repo.clonePath, row.evidencePath) : null;
    if (content === null) throw new ValidationError(`${row.evidencePath} is not in the local clone any more`);
    const found = locateSnippet(content, snippet);
    if (!found) {
      throw new ValidationError(`This code is not in ${row.evidencePath}. Evidence must be copied from that file.`);
    }
    return { ...found, sha: await this.deps.headSha(repo).catch(() => null) };
  }

  private async scan(workspaceId: string, repo: RepoRow): Promise<ConventionsExtractResult> {
    const { deps } = this;
    const clonePath = repo.clonePath;
    if (!clonePath) {
      throw new ValidationError(
        `${repo.fullName} is not cloned yet, so there is no code to scan. Wait for the clone to finish or refresh the repository.`,
      );
    }

    // 1. Code picks the input. No model involved.
    const samples = await this.read(
      clonePath,
      await deps.repoIntel.getConventionSamples(repo.id, SAMPLE_FILES),
      MAX_SAMPLE_CHARS,
    );
    if (samples.length === 0) {
      throw new ValidationError(
        `${repo.fullName} has no indexed source files yet. Wait for indexing to finish or re-index the repository.`,
      );
    }
    const configs = await this.read(clonePath, await deps.findConfigs(clonePath), MAX_CONFIG_CHARS);
    const inputs = [...configs, ...samples];
    const sha = await deps.headSha(repo).catch(() => null);
    const decided = (await deps.repo.list(workspaceId, repo.id)).filter((r) => r.accepted || r.rejected);

    // 2. The one model call.
    const raw = await this.askModel(workspaceId, repo.fullName, inputs, decided.map((r) => r.rule));

    // 3. Code verifies the evidence, then replaces the undecided candidates.
    const files = new Map(inputs.map((f) => [f.path, f.content]));
    const { verified, dropped } = verifyCandidates(raw.candidates, files);
    const saved = await deps.repo.saveScan({
      workspaceId,
      repoId: repo.id,
      sampleFiles: samples.length,
      sha,
      select: (rows) => selectNew(verified, rows),
    });
    if (!saved) throw new NotFoundError('Repo not found');
    return { ...(await this.view(workspaceId, repo.id)), dropped };
  }

  private async askModel(
    workspaceId: string,
    repoName: string,
    inputs: InputFile[],
    decidedRules: string[],
  ): Promise<ConventionExtraction> {
    const { provider, model } = await this.deps.resolveModel(workspaceId);
    const llm = await this.deps.llm(provider); // a missing key has its own clear error
    const sections = [
      `Repository: ${repoName}`,
      ...(decidedRules.length > 0
        ? [`## Already decided\n${wrapUntrusted('decided-rules', decidedRules.map((r) => `- ${r}`).join('\n'))}`]
        : []),
      '## Sampled files',
      ...inputs.map((f) => wrapUntrusted(pathLabel(f.path), clip(f.content, f.maxChars))),
    ];
    try {
      const res = await llm.completeStructured({
        model,
        schema: ConventionExtraction,
        schemaName: EXTRACTION_SCHEMA_NAME,
        messages: [
          { role: 'system', content: await this.deps.systemPrompt() },
          { role: 'user', content: sections.join('\n\n') },
        ],
        temperature: 0,
        maxRetries: EXTRACTION_MAX_RETRIES,
      });
      return res.data;
    } catch (err) {
      if (err instanceof AppError) throw err;
      const reason = err instanceof Error ? err.message.slice(0, 200) : 'unknown error';
      throw new ExternalServiceError(`The model ${model} did not return a usable answer: ${reason}`);
    }
  }

  private async read(clonePath: string, paths: string[], maxChars: number): Promise<InputFile[]> {
    const files = await Promise.all(
      paths.map(async (path) => ({ path, content: await this.deps.readFile(clonePath, path), maxChars })),
    );
    return files.filter((f): f is InputFile => f.content !== null && f.content.trim() !== '');
  }

  private async mustGetRepo(workspaceId: string, repoId: string): Promise<RepoRow> {
    const repo = await this.deps.repos.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }
}
