// @vitest-environment node
// scripts/deploy-fly.sh against fake fly, security, curl and openssl: what it creates, what it leaves alone.
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(__dirname, 'deploy-fly.sh');
const NEW_PASSWORD = 'generated-password-0123456789';

const STUBS: Record<string, string> = {
  fly: `echo "fly $*" >> "$LOG"
case "$1 $2" in
  "auth whoami") echo me ;;
  "apps list") echo " NAME │ OWNER"; [ -n "$HAS_APP" ] && echo " my-annoto │ personal" ;;
  "volumes list") echo " ID │ NAME"; [ -n "$HAS_VOLUME" ] && echo " vol_1 │ annoto_data" ;;
  "secrets list") echo "NAME"; [ -n "$HAS_SECRET" ] && echo "ANNOTO_PASSWORD"
    # Real fly may still be writing when a reader has what it needs: a grep -q in a pipe would kill it (SIGPIPE).
    sleep 0.2; echo "OTHER_SECRET"; [ -n "$HAS_ACME" ] && echo "ACME_DNS" ;;
  "ips list") echo " VERSION │ IP                      │ TYPE                       │ REGION"
    echo " v6      │ 2a09:8280:1::1          │ public ingress (dedicated) │ global"
    echo " v4      │ 66.241.124.1            │ public ingress (shared)    │"
    { [ -n "$HAS_FLYCAST" ] || [ -e "$LOG.flycast" ]; } && echo " v6      │ fdaa:0:1:0:1::2         │ private ingress            │ global" ;;
  "ips allocate-v6") touch "$LOG.flycast" ;;
  "secrets import") echo "stdin $(cat)" >> "$LOG" ;;
esac
exit 0`,
  security: `echo "security $*" >> "$LOG"
if [ "$1" = find-generic-password ]; then [ -n "$KEYCHAIN_PW" ] && echo "$KEYCHAIN_PW" && exit 0; exit 44; fi`,
  curl: `echo "curl $*" >> "$LOG"
case "$*" in
  *--config*) echo "curl-auth $(cat)" >> "$LOG"; echo '{"rev":3,"vaultId":"v1"}' ;;
  *) printf '%s' "\${CURL_STATUS:-401}" ;;
esac`,
  openssl: `echo ${NEW_PASSWORD}`,
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function run(env: Record<string, string> = {}, args: string[] = ['my-annoto']) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-fly-'));
  dirs.push(dir);
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  }
  const log = join(dir, 'log');
  writeFileSync(log, '');
  const out = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, LOG: log, SMOKE_TRIES: '2', SMOKE_WAIT: '0', ...env },
  });
  return { ...out, calls: readFileSync(log, 'utf8').trim().split('\n') };
}

// Each case runs the real script: some 25 processes (bash, sed, awk, grep and the stubs), ~0.4 s alone. Starting
// processes is what a busy computer slows down most, so these get more than the default 5 s.
describe('deploy-fly.sh', { timeout: 20_000 }, () => {
  it('asks for an app name and touches nothing without one', () => {
    const { status, stderr, calls } = run({}, []);
    expect(status).not.toBe(0);
    expect(stderr).toContain('Usage: scripts/deploy-fly.sh [--private] <app> [region]');
    expect(calls.filter((c) => c.startsWith('fly apps') || c.startsWith('fly deploy'))).toEqual([]);
  });

  it('on a fresh account creates the app, volume and password, saves the password, deploys and checks it', () => {
    const { status, calls, stdout } = run();
    expect(status).toBe(0);
    expect(calls).toContain('fly apps create my-annoto --org personal');
    expect(calls).toContain('fly volumes create annoto_data --app my-annoto --region fra --size 1 --yes');
    expect(calls).toContain(`stdin ANNOTO_PASSWORD=${NEW_PASSWORD}`);
    expect(calls).toContain(`security add-generic-password -U -s Annoto sync -a my-annoto.fly.dev -w ${NEW_PASSWORD}`);
    expect(calls.indexOf('fly deploy --app my-annoto --ha=false')).toBeGreaterThan(calls.indexOf('fly secrets import --app my-annoto --stage'));
    expect(calls).toContain(`curl-auth user = ":${NEW_PASSWORD}"`);
    expect(stdout).toContain('https://my-annoto.fly.dev answers: {"rev":3,"vaultId":"v1"}');
  });

  it('run again, creates nothing and keeps the password, then deploys', () => {
    const { status, calls } = run({ HAS_APP: '1', HAS_VOLUME: '1', HAS_SECRET: '1', KEYCHAIN_PW: 'saved-password' });
    expect(status).toBe(0);
    expect(calls.filter((c) => /create|import|add-generic/.test(c))).toEqual([]);
    expect(calls).toContain('fly deploy --app my-annoto --ha=false');
    expect(calls).toContain('curl-auth user = ":saved-password"');
  });

  it('fails, saying where to look, when the server never asks for the password', () => {
    const { status, stderr } = run({ HAS_APP: '1', HAS_VOLUME: '1', HAS_SECRET: '1', CURL_STATUS: '502' });
    expect(status).not.toBe(0);
    expect(stderr).toContain("answered '502', not 401. Check: fly logs --app my-annoto");
  });

  describe('--private', () => {
    const PRIVATE = { HAS_APP: '1', HAS_VOLUME: '1', HAS_SECRET: '1', HAS_ACME: '1', HAS_FLYCAST: '1', KEYCHAIN_PW: 'saved-password', ANNOTO_DOMAIN: 'notes.example.org', CADDY_DNS: 'cloudflare' };

    it('needs the domain and the DNS provider module, and deploys nothing without them', () => {
      const { status, stderr, calls } = run({ ...PRIVATE, ANNOTO_DOMAIN: '' }, ['--private', 'my-annoto']);
      expect(status).not.toBe(0);
      expect(stderr).toContain('--private needs ANNOTO_DOMAIN');
      expect(run({ ...PRIVATE, CADDY_DNS: '' }, ['--private', 'my-annoto']).stderr).toContain('--private needs CADDY_DNS');
      expect(calls.some((c) => c.startsWith('fly deploy'))).toBe(false);
    });

    it('asks for ACME_DNS, the provider block, before deploying', () => {
      const { status, stderr, calls } = run({ ...PRIVATE, HAS_ACME: '' }, ['--private', 'my-annoto']);
      expect(status).not.toBe(0);
      expect(stderr).toContain('github.com/caddy-dns/cloudflare');
      expect(stderr).toContain('fly secrets set --stage --app my-annoto ACME_DNS=');
      expect(calls.some((c) => c.startsWith('fly deploy'))).toBe(false);
    });

    it('deploys the with-caddy image privately, releases the public addresses, and says where the name must point', () => {
      const { status, calls, stdout } = run(PRIVATE, ['--private', 'my-annoto']);
      expect(status).toBe(0);
      expect(calls).toContain(
        'fly deploy --app my-annoto --config fly.private.toml --ha=false --build-target with-caddy --build-arg CADDY_DNS=cloudflare --env ANNOTO_DOMAIN=notes.example.org --flycast --no-public-ips',
      );
      expect(calls).toContain('fly ips release 2a09:8280:1::1 --app my-annoto');
      expect(calls).toContain('fly ips release 66.241.124.1 --app my-annoto');
      expect(calls.filter((c) => c.startsWith('fly ips release'))).toHaveLength(2);
      expect(stdout).toContain('AAAA record for notes.example.org to fdaa:0:1:0:1::2');
      expect(stdout).toContain('https://notes.example.org answers');
      // Straight to the private address: a lookup before the AAAA record exists would be cached as "no such name".
      const checks = calls.filter((c) => c.startsWith('curl '));
      expect(checks.length).toBeGreaterThan(0);
      for (const c of checks) expect(c).toContain('--resolve notes.example.org:443:[fdaa:0:1:0:1::2]');
    });

    it('an app that had public addresses gets its private one before they go (deploy --flycast skips it then)', () => {
      const { status, calls, stdout } = run({ ...PRIVATE, HAS_FLYCAST: '' }, ['--private', 'my-annoto']);
      expect(status).toBe(0);
      const allocate = calls.indexOf('fly ips allocate-v6 --private --app my-annoto');
      expect(allocate).toBeGreaterThan(-1);
      expect(allocate).toBeLessThan(calls.indexOf('fly ips release 2a09:8280:1::1 --app my-annoto'));
      expect(stdout).toContain('AAAA record for notes.example.org to fdaa:0:1:0:1::2');
    });

    it('says what to check when the private name does not answer', () => {
      const { status, stderr } = run({ ...PRIVATE, CURL_STATUS: '000' }, ['--private', 'my-annoto']);
      expect(status).not.toBe(0);
      expect(stderr).toContain('Is this computer on the WireGuard network?');
    });
  });
});
