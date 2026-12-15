#!/usr/bin/env node
/**
 * R9: воспроизводимая проверка производительности на синтетических контрольных
 * проектах (этап 12 плана релиза).
 *
 * Использует только уже установленный `esbuild` (devDependency проекта): собирает
 * `scripts/perf-scenarios.ts` в один временный ESM-модуль и исполняет его в Node
 * с `--expose-gc`, чтобы замер памяти был честным. Никаких новых зависимостей,
 * сети и платных вызовов.
 *
 * Запуск:
 *   pnpm run perf:check
 *   PERF_JSON=perf-report.json pnpm run perf:check
 *
 * Скрипт печатает эталонную машину, цели из плана (12.2), таблицу замеров и
 * завершается с кодом 1, если какая-то цель/бюджет превышены.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { cpus, totalmem, platform, release, arch, tmpdir, endianness } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

// Перезапуск с --expose-gc: иначе global.gc недоступен и замер памяти шумный.
if (typeof global.gc !== 'function' && !process.env.PERF_CHECK_CHILD) {
  const result = spawnSync(
    process.execPath,
    ['--expose-gc', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
    { stdio: 'inherit', env: { ...process.env, PERF_CHECK_CHILD: '1' } }
  );
  process.exit(result.status ?? 1);
}

function git(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

function machineInfo() {
  const cpu = cpus()[0];
  let pkg = {};
  try {
    pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  } catch {
    /* без package.json версия неизвестна */
  }
  const commit = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain']);
  return {
    date: new Date().toISOString(),
    os: `${platform()} ${release()} (${arch()}, ${endianness()})`,
    cpu: cpu ? `${cpu.model} · ${cpus().length} логических ядер` : 'неизвестно',
    memoryGb: Number((totalmem() / (1024 ** 3)).toFixed(1)),
    node: process.version,
    v8: process.versions.v8,
    appVersion: pkg.version ?? 'неизвестно',
    gitCommit: commit ? `${commit}${dirty ? ' (+рабочие изменения)' : ''}` : 'нет git',
  };
}

function formatMs(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} с`;
  if (ms >= 10) return `${ms.toFixed(1)} мс`;
  return `${ms.toFixed(2)} мс`;
}

function printReport(machine, report) {
  console.log('Орихалк Логос · R9 perf:check');
  console.log('='.repeat(72));
  console.log('Эталонная среда:');
  for (const [label, value] of [
    ['Дата запуска', machine.date],
    ['ОС', machine.os],
    ['Процессор', machine.cpu],
    ['Память', `${machine.memoryGb} ГБ`],
    ['Node / V8', `${machine.node} / ${machine.v8}`],
    ['Версия приложения', machine.appVersion],
    ['Коммит', machine.gitCommit],
  ]) {
    console.log(`  ${label}: ${value}`);
  }

  console.log('\nЦелевые показатели плана (этап 12.2):');
  for (const target of report.targets) {
    console.log(`  - ${target.label}: до ${formatMs(target.targetMs)} (${target.source})`);
  }

  console.log('\nСинтетические контрольные проекты:');
  for (const [label, value] of Object.entries(report.synthetic)) {
    console.log(`  - ${label}: ${value}`);
  }

  console.log('\nЗамеры:');
  const rows = report.scenarios.map(scenario => ({
    ok: scenario.passed ? 'OK' : 'FAIL',
    label: scenario.label,
    actual: formatMs(scenario.ms),
    limit:
      scenario.targetMs !== undefined
        ? `<= ${formatMs(scenario.targetMs)}`
        : scenario.budgetMs !== undefined
          ? `<= ${formatMs(scenario.budgetMs)}`
          : '—',
    detail: scenario.detail,
  }));
  const widths = {
    ok: 4,
    label: Math.max(4, ...rows.map(row => row.label.length)),
    actual: Math.max(6, ...rows.map(row => row.actual.length)),
    limit: Math.max(6, ...rows.map(row => row.limit.length)),
  };
  console.log(
    `  ${'OK'.padEnd(widths.ok)}  ${'Сценарий'.padEnd(widths.label)}  ${'Факт'.padEnd(widths.actual)}  ${'Цель'.padEnd(widths.limit)}  Детали`
  );
  console.log(
    `  ${'-'.repeat(widths.ok)}  ${'-'.repeat(widths.label)}  ${'-'.repeat(widths.actual)}  ${'-'.repeat(widths.limit)}  ${'-'.repeat(40)}`
  );
  for (const row of rows) {
    console.log(
      `  ${row.ok.padEnd(widths.ok)}  ${row.label.padEnd(widths.label)}  ${row.actual.padEnd(widths.actual)}  ${row.limit.padEnd(widths.limit)}  ${row.detail}`
    );
  }

  console.log('\nПамять (после принудительного GC):');
  for (const item of report.memory) {
    console.log(
      `  ${item.passed ? 'OK' : 'FAIL'}  ${item.label}: ${item.beforeMb.toFixed(1)} → ${item.afterMb.toFixed(1)} МБ (Δ ${item.deltaMb.toFixed(2)} МБ, бюджет ${item.budgetMb} МБ)`
    );
  }

  const failed = [
    ...report.scenarios.filter(item => !item.passed),
    ...report.memory.filter(item => !item.passed),
  ];
  console.log('\n' + '='.repeat(72));
  if (failed.length === 0) {
    console.log(
      `Итог: все ${report.scenarios.length} замеров и ${report.memory.length} проверка памяти в пределах целей.`
    );
  } else {
    console.log(`Итог: превышений — ${failed.length}:`);
    for (const item of failed) console.log(`  ! ${item.label}`);
  }
}

async function main() {
  const outFile = join(tmpdir(), `orihalc-perf-${randomUUID()}.mjs`);
  try {
    const result = await build({
      entryPoints: [join(HERE, 'perf-scenarios.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      target: 'node22',
      logLevel: 'silent',
      define: {
        // В браузерных модулях встречается `process.env.NODE_ENV` / `import.meta.env`,
        // которых в Node-бандле нет: подставляем безопасные значения.
        'import.meta.env.MODE': '"production"',
        'import.meta.env.DEV': 'false',
        'import.meta.env.PROD': 'true',
        'process.env.NODE_ENV': '"production"',
      },
    });
    const output = result.outputFiles?.[0];
    if (!output) throw new Error('esbuild не вернул результат сборки');
    await writeFile(outFile, output.text, 'utf8');
    const mod = await import(`${pathToFileURL(outFile).href}?t=${Date.now()}`);
    const report = await mod.runScenarios();
    const machine = machineInfo();
    printReport(machine, report);

    if (process.env.PERF_JSON) {
      const jsonPath = resolve(ROOT, process.env.PERF_JSON);
      await writeFile(
        jsonPath,
        JSON.stringify({ machine, ...report }, null, 2) + '\n',
        'utf8'
      );
      console.log(`JSON-отчёт: ${jsonPath}`);
    }

    const failed = [
      ...report.scenarios.filter(item => !item.passed),
      ...report.memory.filter(item => !item.passed),
    ];
    process.exitCode = failed.length === 0 ? 0 : 1;
  } finally {
    rmSync(outFile, { force: true });
  }
}

main().catch(error => {
  console.error('perf:check упал:', error);
  process.exitCode = 1;
});
