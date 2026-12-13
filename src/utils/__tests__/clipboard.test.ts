import { describe, it, expect, vi, afterEach } from 'vitest';
import { copyTextToClipboard } from '../clipboard';

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeTextarea() {
  return {
    value: '',
    style: {} as Record<string, string>,
    setAttribute: vi.fn(),
    focus: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
  };
}

describe('copyTextToClipboard', () => {
  it('uses navigator.clipboard when available', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    const ok = await copyTextToClipboard('привет');

    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('привет');
  });

  it('falls back to a hidden textarea + execCommand when clipboard is missing', async () => {
    vi.stubGlobal('navigator', {});
    const execCommand = vi.fn(() => true);
    const body = { appendChild: vi.fn(), removeChild: vi.fn() };
    vi.stubGlobal('document', {
      body,
      createElement: vi.fn(() => fakeTextarea()),
      execCommand,
      getSelection: () => null,
    });

    const ok = await copyTextToClipboard('текст');

    expect(ok).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(body.appendChild).toHaveBeenCalledTimes(1);
    expect(body.removeChild).toHaveBeenCalledTimes(1);
  });

  it('falls back when the clipboard API rejects', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) },
    });
    const execCommand = vi.fn(() => true);
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      createElement: () => fakeTextarea(),
      execCommand,
      getSelection: () => null,
    });

    expect(await copyTextToClipboard('текст')).toBe(true);
    expect(execCommand).toHaveBeenCalled();
  });

  it('returns false for empty text', async () => {
    vi.stubGlobal('navigator', {});
    expect(await copyTextToClipboard('')).toBe(false);
  });

  it('returns false when both clipboard and fallback fail', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      createElement: () => fakeTextarea(),
      execCommand: () => false,
      getSelection: () => null,
    });

    expect(await copyTextToClipboard('x')).toBe(false);
  });
});
