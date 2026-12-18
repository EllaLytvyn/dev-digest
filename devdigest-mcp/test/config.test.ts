import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../src/config.js';

describe('parseConfig', () => {
  it('uses loopback and 180 s by default, and treats empty values as unset', () => {
    expect(parseConfig({})).toEqual({ apiUrl: 'http://127.0.0.1:3001', runWaitMs: 180_000 });
    expect(parseConfig({ DEVDIGEST_API_URL: '', DEVDIGEST_RUN_WAIT_SECONDS: ' ' })).toEqual({
      apiUrl: 'http://127.0.0.1:3001',
      runWaitMs: 180_000,
    });
  });

  it('accepts loopback hosts and normalises the trailing slash', () => {
    expect(parseConfig({ DEVDIGEST_API_URL: 'http://localhost:4000/' }).apiUrl).toBe('http://localhost:4000');
    expect(parseConfig({ DEVDIGEST_API_URL: 'http://[::1]:3001' }).apiUrl).toBe('http://[::1]:3001');
    expect(parseConfig({ DEVDIGEST_RUN_WAIT_SECONDS: '0' }).runWaitMs).toBe(0);
    expect(parseConfig({ DEVDIGEST_RUN_WAIT_SECONDS: '600' }).runWaitMs).toBe(600_000);
  });

  it.each([
    'https://evil.tld',
    'https://127.0.0.1:3001',
    'http://127.0.0.1.evil.tld',
    'http://u:p@127.0.0.1',
    'http://127.0.0.1:3001/api',
    'http://127.0.0.1:3001/?x=1',
    'http://127.0.0.1:3001/#frag',
    'http://192.168.1.5:3001',
    'not a url',
  ])('rejects API url %s without echoing it', (url) => {
    const run = () => parseConfig({ DEVDIGEST_API_URL: url });
    expect(run).toThrow(ConfigError);
    expect(run).toThrow(/DEVDIGEST_API_URL/);
    try {
      run();
    } catch (err) {
      expect((err as Error).message).not.toContain('evil');
      expect((err as Error).message).not.toContain('u:p');
    }
  });

  it.each(['abc', '-1', '1.5', '601', '1e3'])('rejects wait %s', (value) => {
    expect(() => parseConfig({ DEVDIGEST_RUN_WAIT_SECONDS: value })).toThrow(ConfigError);
  });
});
