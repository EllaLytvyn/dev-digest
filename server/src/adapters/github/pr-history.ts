/**
 * pr-history adapter — merged PRs that touched given files, one GraphQL request.
 *
 * Port + implementation live together (like `adapters/archive`). The query text
 * depends only on the NUMBER of files; owner, name, ref, paths and limits travel
 * as GraphQL variables, never interpolated into the query string.
 */
import { Octokit } from 'octokit';
import type { RepoRef } from '@devdigest/shared';
import { withRetry, withTimeout } from '../../platform/resilience.js';

const TIMEOUT = 15_000;

export interface TouchingPr {
  path: string;
  number: number;
  title: string;
  author: string;
  mergedAt: string;
}

export interface PrHistoryQuery {
  baseBranch: string;
  paths: string[];
  commitsPerFile: number;
}

export interface PrHistoryReader {
  /** One row per (file, PR) pair. */
  mergedPrsTouching(repo: RepoRef, q: PrHistoryQuery): Promise<TouchingPr[]>;
}

export type GraphqlFn = (query: string, variables: Record<string, unknown>) => Promise<unknown>;

interface PrNode {
  number: number;
  title: string;
  mergedAt: string | null;
  author: { login: string } | null;
  repository: { nameWithOwner: string };
}
interface HistoryNode {
  associatedPullRequests?: { nodes?: (PrNode | null)[] | null } | null;
}
interface HistoryResponse {
  repository: {
    nameWithOwner: string;
    ref: { target: Record<string, { nodes?: (HistoryNode | null)[] | null } | undefined> | null } | null;
  } | null;
}

const PRS_PER_COMMIT = 5;

export function buildQuery(fileCount: number): string {
  const vars = Array.from({ length: fileCount }, (_, i) => `$p${i}: String!`).join(', ');
  const fields = Array.from(
    { length: fileCount },
    (_, i) =>
      `f${i}: history(first: $commits, path: $p${i}) { nodes { associatedPullRequests(first: $prs) { nodes { number title mergedAt author { login } repository { nameWithOwner } } } } }`,
  ).join('\n');
  return `query($owner: String!, $name: String!, $ref: String!, $commits: Int!, $prs: Int!, ${vars}) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    ref(qualifiedName: $ref) {
      target {
        ... on Commit {
${fields}
        }
      }
    }
  }
}`;
}

export class OctokitPrHistoryReader implements PrHistoryReader {
  private readonly graphql: GraphqlFn;

  constructor(token: string, graphql?: GraphqlFn) {
    this.graphql =
      graphql ?? ((query, variables) => new Octokit({ auth: token }).graphql(query, variables));
  }

  async mergedPrsTouching(repo: RepoRef, q: PrHistoryQuery): Promise<TouchingPr[]> {
    if (q.paths.length === 0) return [];
    const variables: Record<string, unknown> = {
      owner: repo.owner,
      name: repo.name,
      ref: `refs/heads/${q.baseBranch}`,
      commits: q.commitsPerFile,
      prs: PRS_PER_COMMIT,
    };
    q.paths.forEach((p, i) => {
      variables[`p${i}`] = p;
    });
    const query = buildQuery(q.paths.length);
    const data = (await withRetry(
      () => withTimeout(this.graphql(query, variables), TIMEOUT),
      { retries: 1 },
    )) as HistoryResponse;

    const repoNode = data.repository;
    const target = repoNode?.ref?.target;
    if (!repoNode || !target) return [];
    const expected = repoNode.nameWithOwner.toLowerCase();

    const rows: TouchingPr[] = [];
    q.paths.forEach((path, i) => {
      for (const commit of target[`f${i}`]?.nodes ?? []) {
        for (const pr of commit?.associatedPullRequests?.nodes ?? []) {
          if (!pr || !pr.mergedAt) continue;
          if (pr.repository.nameWithOwner.toLowerCase() !== expected) continue;
          rows.push({
            path,
            number: pr.number,
            title: pr.title,
            author: pr.author?.login ?? 'ghost',
            mergedAt: pr.mergedAt,
          });
        }
      }
    });
    return rows;
  }
}
