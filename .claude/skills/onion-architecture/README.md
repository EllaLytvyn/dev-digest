# onion-architecture

**Version:** 1.0.0 · **Updated:** 2026-12-02 · **Scope:** Backend (`server/`, `reviewer-core/`)

Agent skill that enforces Onion Architecture in the DevDigest backend: the layer map, the
inward-only dependency rule, and the single allowed home for each tool (Fastify, Zod, Drizzle,
external SDKs, jobs, DI). Backed by a machine check (`server/.dependency-cruiser.cjs`) that
runs in CI with a shrink-only baseline of existing violations.

## Decisions taken (2026-12-02)

| Question | Decision | Why |
|---|---|---|
| Services take `Container` or narrow deps? | Narrow, constructor-injected deps for **new** services; existing ones migrate when touched | Service locator hides dependencies (Seemann); a big-bang refactor is not worth the risk |
| Existing violations? | Frozen in a baseline that may only shrink; boy-scout fix on touch | CI is green from day one and debt cannot grow |
| CI? | Check runs in `server-unit.yml` typecheck job | A rule that is not enforced decays |
| `OpenRouterProvider` in reviewer-core? | Documented exception, limited to `reviewer-core/src/llm/` | CI agent-runner consumes reviewer-core without the server container |
| Repository interfaces? | Not required while a repository has one implementation | Integration tests run real Postgres; an interface would add ceremony only |
| Entity classes? | No — Zod types + pure functions are the domain model | Avoid over-engineering |

## What it does not cover

| Topic | Skill |
|---|---|
| Routes, plugins, hooks, error handler | `fastify-best-practices` |
| Query syntax, relations, transactions, migrations | `drizzle-orm-patterns` |
| Tables, indexes, constraints | `postgresql-table-design` |
| Schema syntax, parsing | `zod` |
| Untrusted input, secrets, auth | `security` |
| Frontend structure | `frontend-ui-architecture` |

## Layout

```
onion-architecture/
  SKILL.md                         # layer map, rules, decision table, checklist, red flags
  README.md                        # this file: decisions, sources
  references/
    layer-map.md                   # every path → layer; frozen violations + fixes
    tool-rules.md                  # good/bad code per tool (Fastify, Zod, Drizzle, SDKs, DI, jobs)
    enforcing-boundaries.md        # dependency-cruiser rules, baseline policy, CI
```

## Sources

Trust levels: 🟢 official docs · 🔵 recognised author / reference repo · ⚪ community.
Sources were reviewed through search excerpts; read the full page before quoting one as the
basis of a new rule.

### Onion and related architectures
| Source | Level | Used for |
|---|---|---|
| [Jeffrey Palermo — The Onion Architecture, part 1](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/) · [part 2](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-2/) · [part 4](https://jeffreypalermo.com/tag/onion-architecture) | 🔵 | Original: independent object model at the centre, inner layers define interfaces, outer layers implement them, infrastructure externalised |
| [Robert C. Martin — The Clean Architecture (2012)](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) | 🔵 | The Dependency Rule: source dependencies point inward only |
| [Alistair Cockburn — Hexagonal Architecture](https://alistaircockburn.com/Articles/Hexagonal-Architecture) · [Wikipedia](https://en.wikipedia.org/wiki/Hexagonal_architecture_(software)) | 🔵 | Ports & adapters, driving vs driven adapters |
| [Herberto Graça — DDD, Hexagonal, Onion, Clean, CQRS… How I put it all together](https://herbertograca.com/2017/11/16/explicit-architecture-01-ddd-hexagonal-onion-clean-cqrs-how-i-put-it-all-together/) · [Onion Architecture](https://herbertograca.com/2017/09/21/onion-architecture/) | 🔵 | How Onion = DDD layers inside Ports & Adapters; application layer = use cases |
| [Allegro Tech — Onion Architecture](https://blog.allegro.tech/2023/02/onion-architecture.html) · [NDepend — Onion Architecture layers](https://blog.ndepend.com/onion-architecture-layers/) · [Milan Jovanović — Dependency Rule](https://milanjovanovic.tech/blog/dependency-rule-clean-architecture) | ⚪ | Consensus check, practical pitfalls |

### Node.js / TypeScript
| Source | Level | Used for |
|---|---|---|
| [Khalil Stemmler — Clean Node.js Architecture](https://khalilstemmler.com/articles/enterprise-typescript-nodejs/clean-nodejs-architecture/) | 🔵 | Layering in TS backends |
| [Domain-Driven Hexagon](https://github.com/thecooldrop/domain-driven-hexagon) (fork of sairyss/domain-driven-hexagon) | 🔵 | Reference repo: ports in core, adapters in infrastructure |
| [Remo Jansen — Onion Architecture in Node.js with TypeScript](https://dev.to/remojansen/implementing-the-onion-architecture-in-nodejs-with-typescript-and-inversifyjs-10ad) · [Fresh Onion](https://dev.to/remojansen/enforce-clean-architecture-in-your-typescript-projects-with-fresh-onion-45pi) | ⚪ | TS example; idea of machine-enforcing layers |
| [melzar/onion-architecture-boilerplate](https://awesome.ecosyste.ms/projects/github.com%2FMelzar%2Fonion-architecture-boilerplate) | ⚪ | Example layer access rules |

### DI and composition root
| Source | Level | Used for |
|---|---|---|
| [Mark Seemann — Service Locator is an Anti-Pattern](https://blog.ploeh.dk/2010/02/03/ServiceLocatorisanAnti-Pattern) · [Composition Root location](https://blog.ploeh.dk/2019/06/17/composition-root-location/) · [Service Locator violates encapsulation](https://blog.ploeh.dk/2015/10/26/service-locator-violates-encapsulation/) | 🔵 | Rule 3–4: one composition root, narrow constructor deps |
| [Jimmy Bogard — Service Locator is not an Anti-Pattern](https://www.jimmybogard.com/service-locator-is-not-an-anti-pattern) | 🔵 | Counter-view — why legacy `Container` services are tolerated |

### Fastify
| Source | Level | Used for |
|---|---|---|
| [Fastify — Plugins Guide](https://fastify.dev/docs/v5.7.x/Guides/Plugins-Guide/) · [Type Providers](https://fastify.dev/docs/latest/Reference/Type-Providers/) | 🟢 | Module = encapsulated plugin; Zod at the edge |
| [Nearform — Complete Guide to the Fastify Plugin System](https://nearform.com/blog/complete-guide-fastify-plugin-system) · [Eomm — Fastify encapsulation](https://www.github.com/Eomm/blog-posts/blob/master/posts/bonus-fastify-encapsulation.md) | 🔵 | Encapsulation, when to use `fastify-plugin` |
| [fastify-type-provider-zod](https://npmjs.com/package/fastify-type-provider-zod) · [@fastify/awilix](https://www.npmjs.com/package/@fastify/awilix) | 🟢 | Type provider in use; awilix noted as a DI alternative (not adopted) |

### Zod / validation at the boundary
| Source | Level | Used for |
|---|---|---|
| [Alexis King — Parse, don't validate](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) · [TS version (cekrem)](https://cekrem.github.io/posts/parse-dont-validate-typescript) | 🔵 | Validate once at the edge, pass typed values inward |

### Drizzle / repository
| Source | Level | Used for |
|---|---|---|
| [Drizzle — Transactions](https://orm.drizzle.team/docs/transactions) | 🟢 | Rule 7: unit of work |
| [Repository pattern with Drizzle (NestJS)](https://medium.com/@vimulatus/repository-pattern-in-nest-js-with-drizzle-orm-e848aa75ecae) · [Stop massacring the Repository Pattern](https://dev.to/adamthedeveloper/stop-massacring-the-repository-pattern-a-love-letter-to-separation-of-concerns-2c38) | ⚪ | Keep ORM inside repositories |

### Enforcement
| Source | Level | Used for |
|---|---|---|
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | 🟢 | `forbidden` rules, `depcruise-baseline`, `--ignore-known` |
| [Avoid cross-module dependencies with dependency-cruiser](https://dev.to/jacobandrewsky/avoid-cross-module-dependencies-with-dependency-cruiser-3b0b) · [ArchUnitTS](https://github.com/LukasNiessen/ArchUnitTS) | ⚪ | Cross-module rule; alternative tool |
