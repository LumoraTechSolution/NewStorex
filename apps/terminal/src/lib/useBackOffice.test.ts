import { describe, expect, it } from 'vitest';

import { requestHeaders } from './useBackOffice';

/**
 * These guard one bug: the licence install sent `Content-Type` itself while the helper added
 * `content-type`, both survived into the object literal, and `new Headers(record)` appended them
 * into `application/json, application/json`. The backend answered 415 and the only visible symptom
 * was a key that checked out and then refused to save.
 */
describe('requestHeaders', () => {
  it('carries the bearer token', () => {
    const headers = requestHeaders({}, 'abc');
    expect(headers.get('authorization')).toBe('Bearer abc');
  });

  it('adds a JSON content type when there is a body', () => {
    const headers = requestHeaders({ method: 'POST', body: '{}' }, 'abc');
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('sends no content type when there is no body', () => {
    expect(requestHeaders({ method: 'POST' }, 'abc').has('content-type')).toBe(false);
  });

  it('does not duplicate a content type the caller spelled differently', () => {
    const headers = requestHeaders(
      { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } },
      'abc',
    );
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('keeps the caller other headers', () => {
    const headers = requestHeaders({ headers: { 'x-trace': '7' } }, 'abc');
    expect(headers.get('x-trace')).toBe('7');
  });

  it('never lets a caller override the token', () => {
    const headers = requestHeaders({ headers: { Authorization: 'Bearer stale' } }, 'fresh');
    expect(headers.get('authorization')).toBe('Bearer fresh');
  });
});
