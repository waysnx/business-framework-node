/**
 * WBF-05: package version consistency.
 *
 * package.json is the single source of truth. The public export, the CLI
 * version output and the doctor output must all report the version declared
 * there, without a second hardcoded value.
 */
import * as fs from 'fs';
import * as path from 'path';
import { version as exportedVersion } from '../index';
import { version as moduleVersion } from '../version';
import { main } from '../cli';
import { doctor } from '../cli/commands/doctor';

const PACKAGE_ROOT = path.join(__dirname, '..', '..');
const MANIFEST_PATH = path.join(PACKAGE_ROOT, 'package.json');
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as { version: string };

/** Runtime version-reporting sources that must not contain a literal package version. */
const VERSION_REPORTING_SOURCES = [
  path.join(PACKAGE_ROOT, 'src', 'index.ts'),
  path.join(PACKAGE_ROOT, 'src', 'cli', 'index.ts'),
  path.join(PACKAGE_ROOT, 'src', 'cli', 'commands', 'doctor.ts'),
];

describe('WBF-05: public version export', () => {
  it('matches the version declared in package.json', () => {
    expect(exportedVersion).toBe(manifest.version);
  });

  it('is a string', () => {
    expect(typeof exportedVersion).toBe('string');
  });

  it('the internal version module matches package.json', () => {
    expect(moduleVersion).toBe(manifest.version);
  });
});

describe('WBF-05: CLI version output', () => {
  it.each([['--version'], ['version'], ['-v']])('%s reports the package.json version', async (flag) => {
    const result = await main([flag]);

    expect(result.success).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.output).toBe(`WaysNX Business Framework (WBF) v${manifest.version}`);
  });
});

describe('WBF-05: doctor version output', () => {
  it('reports the package.json version in the WBF Package check', async () => {
    const result = await doctor({ command: 'doctor', args: [], flags: {}, json: false });
    const line = result.output.split('\n').find((l) => l.includes('WBF Package'));

    expect(line).toBeDefined();
    expect(line).toContain(`v${manifest.version}`);
  });
});

describe('WBF-05: no stale hardcoded version in runtime reporting paths', () => {
  it.each(VERSION_REPORTING_SOURCES.map((file) => [path.relative(PACKAGE_ROOT, file), file]))(
    '%s contains no literal semantic version',
    (_label, file) => {
      const source = fs.readFileSync(file as string, 'utf8');
      // A v-prefixed version anywhere (e.g. `... (WBF) v0.4.0`), or a quoted bare semver (e.g. '0.4.0').
      const literal = /\bv\d+\.\d+\.\d+\b|['"`]\d+\.\d+\.\d+['"`]/;

      expect(literal.test(source)).toBe(false);
    }
  );
});

describe('WBF-05: future package.json version is reported without source edits', () => {
  it('the version module and the CLI report a changed manifest version', async () => {
    let moduleValue = '';
    let cliOutput = '';

    await jest.isolateModulesAsync(async () => {
      jest.doMock(MANIFEST_PATH, () => ({ ...manifest, version: '9.9.9' }));
      const versionModule = require('../version') as { version: string };
      const cli = require('../cli') as { main: (args: string[]) => Promise<{ output: string }> };
      moduleValue = versionModule.version;
      cliOutput = (await cli.main(['--version'])).output;
    });
    jest.dontMock(MANIFEST_PATH);

    expect(moduleValue).toBe('9.9.9');
    expect(cliOutput).toBe('WaysNX Business Framework (WBF) v9.9.9');
  });
});
