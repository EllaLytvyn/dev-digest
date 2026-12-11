import type { SmartDiffRole } from '@devdigest/shared';
import { CLASSIFY_RULES } from './constants.js';

interface CompiledRule {
  role: SmartDiffRole;
  matchers: { basenameOnly: boolean; re: RegExp }[];
}

function globToRegExp(glob: string): RegExp {
  let src = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i] as string;
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          src += '(?:.*/)?';
          i += 2;
        } else {
          src += '.*';
          i += 1;
        }
      } else {
        src += '[^/]*';
      }
    } else {
      src += ch.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
    }
  }
  return new RegExp(`^${src}$`);
}

// Built once from our own constant patterns (never from user input).
const COMPILED: readonly CompiledRule[] = CLASSIFY_RULES.map((rule) => ({
  role: rule.role,
  matchers: rule.patterns.map((p) => ({ basenameOnly: !p.includes('/'), re: globToRegExp(p) })),
}));

function normalize(path: string): string {
  let p = path.replace(/\\/g, '/');
  while (p.startsWith('./')) p = p.slice(2);
  return p;
}

export function classifyFile(path: string): SmartDiffRole {
  const full = normalize(path);
  const base = full.slice(full.lastIndexOf('/') + 1);
  for (const rule of COMPILED) {
    if (rule.matchers.some((m) => m.re.test(m.basenameOnly ? base : full))) return rule.role;
  }
  return 'core';
}
