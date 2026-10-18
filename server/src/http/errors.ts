import type { z } from 'zod';

/** An expected failure with an HTTP status and a stable code the UI can act on. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, message: string, extra?: Record<string, unknown>) =>
  new HttpError(409, code, message, extra);

/** Validate input with a zod schema, turning failures into a readable 400. */
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue?.path.join('.');
  throw new HttpError(
    400,
    'VALIDATION',
    path ? `${path}: ${issue?.message ?? 'invalid'}` : (issue?.message ?? 'Invalid input'),
  );
}
