export class NsuidMapError extends Error {
  readonly status?: number;
  readonly url?: string;
  readonly location?: string;
  readonly retryable: boolean;
  /** Minimum wait requested by a transient HTTP response, in milliseconds. */
  readonly retryAfterMs?: number;
  readonly kind: 'network' | 'timeout' | 'abort' | 'http' | 'graphql' | 'response' | 'other';
  /**
   * For `kind: 'graphql'`, the first error's identity. `title` alone is
   * ambiguous: INVALID_PARAM covers a field upstream does not know (HTTP 400,
   * no `path`), an id it refuses, and a field that needs a store context
   * (HTTP 200, with `path`); `errorCode` separates FORBIDDEN 5203 and the
   * query-cost limit 1806 from both.
   */
  readonly graphql?: {
    title?: string;
    module?: string;
    errorCode?: string;
    path?: Array<string | number>;
  };

  constructor(
    message: string,
    opts?: {
      status?: number;
      url?: string;
      location?: string;
      cause?: unknown;
      retryable?: boolean;
      retryAfterMs?: number;
      kind?: NsuidMapError['kind'];
      graphql?: NsuidMapError['graphql'];
    },
  ) {
    super(message, { cause: opts?.cause });
    this.name = 'NsuidMapError';
    this.status = opts?.status;
    this.url = opts?.url;
    this.location = opts?.location;
    this.retryable = opts?.retryable ?? false;
    this.retryAfterMs = opts?.retryAfterMs;
    this.kind = opts?.kind ?? 'other';
    if (opts?.graphql) this.graphql = opts.graphql;
  }
}
