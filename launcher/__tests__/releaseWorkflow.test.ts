import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const workflowPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.github/workflows/release.yml'
);
const workflow = readFileSync(workflowPath, 'utf8');

/** Минимальный разборчик YAML: секции джобов начинаются с двух пробелов. */
function jobBody(name: string) {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line === `  ${name}:`);
  if (start < 0) throw new Error(`Джоб ${name} не найден в release.yml`);
  const next = lines.findIndex((line, index) => index > start && /^ {2}[a-z][a-z-]*:$/.test(line));
  return lines.slice(start, next < 0 ? undefined : next).join('\n');
}

const TAG_GATE = "if: github.ref_type == 'tag' && startsWith(github.ref, 'refs/tags/v')";

describe('релизный контур', () => {
  it('пускает web/desktop/publish только по тегу v*', () => {
    for (const job of ['web', 'desktop', 'publish']) {
      expect(jobBody(job), `джоб ${job}`).toContain(TAG_GATE);
    }
    expect(workflow).toContain('workflow_dispatch:');
    // Ручной прогон имеет build-only шаг, но не публикует релиз.
    expect(jobBody('verify')).toContain("if: github.event_name == 'workflow_dispatch'");
  });

  it('имя web-архива берёт версию из package.json, а не из ref', () => {
    const web = jobBody('web');
    expect(web).toContain(`VERSION="$(node -p "require('./package.json').version")"`);
    expect(web).not.toContain('VERSION="${GITHUB_REF_NAME#v}"');
  });

  it('publish отказывается трогать не-draft релиз', () => {
    const publish = jobBody('publish');
    expect(publish).toContain('gh release view "$RELEASE_TAG" --json isDraft --jq .isDraft');
    expect(publish).toContain('[ "$VIEW" != "true" ]');
    expect(publish).toContain('release not found');
    expect(publish).toContain('gh release create "$RELEASE_TAG"');
    expect(publish).toContain('exit 1');
    expect(publish).toContain('SHA256SUMS');
  });

  it('сохраняет пиннинг actions и права джобов', () => {
    const uses = [...workflow.matchAll(/uses: (\S+@\S+)/g)].map(match => match[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const value of uses) expect(value).toMatch(/@[0-9a-f]{40}$/);
    expect(workflow).toContain('permissions: {}');
    // Сборки кладут файлы прямо в черновик релиза (квота upload-artifact общая
    // на аккаунт), поэтому им нужен write, как и публикатору.
    expect(jobBody('prepare')).toContain('contents: write');
    expect(jobBody('web')).toContain('contents: write');
    expect(jobBody('desktop')).toContain('contents: write');
    expect(jobBody('publish')).toContain('contents: write');
  });
});
