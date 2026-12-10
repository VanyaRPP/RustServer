import { HttpException } from '@nestjs/common';
import type { Msg } from '@rust-panel/shared';
import en from '@rust-panel/shared/messages/en.json';

// Everything the API says to people (errors, panel console lines, task stages) is a code with
// parameters from packages/shared/messages/en.json. The panel translates the code; `text` is
// the English wording, for API clients and as a fallback.

export type MessageCode = keyof typeof en;
export type MsgParams = Record<string, string | number>;

/** Fills {placeholders}; an empty value ("Oxide {version} is installed") must not leave a double space. */
function format(template: string, params?: MsgParams): string {
  return template
    .replace(/\{(\w+)\}/g, (_whole, key: string) => (params && key in params ? String(params[key]) : ''))
    .replace(/ {2,}/g, ' ')
    .trim();
}

export function msg(code: MessageCode, params?: MsgParams): Msg {
  return { code, ...(params ? { params } : {}), text: format(en[code], params) };
}

/** A message code, checked by the compiler: for validation decorators, whose `message` is a plain string. */
export const code = (value: MessageCode): MessageCode => value;

export function isMessageCode(value: unknown): value is MessageCode {
  return typeof value === 'string' && Object.hasOwn(en, value);
}

/** An HTTP error the panel can translate. Body: {statusCode, message (English), code, params}. */
export class PanelException extends HttpException {
  readonly msg: Msg;

  constructor(status: number, code: MessageCode, params?: MsgParams) {
    const m = msg(code, params);
    super({ statusCode: status, message: m.text, code: m.code, params: m.params }, status);
    this.msg = m;
  }
}

export const badRequest = (code: MessageCode, params?: MsgParams) => new PanelException(400, code, params);
export const notFound = (code: MessageCode, params?: MsgParams) => new PanelException(404, code, params);
export const conflict = (code: MessageCode, params?: MsgParams) => new PanelException(409, code, params);
export const badGateway = (code: MessageCode, params?: MsgParams) => new PanelException(502, code, params);

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** What went wrong, as a message for the panel console. */
export function errorMsg(err: unknown): Msg {
  return err instanceof PanelException ? err.msg : msg('task.error', { error: errorText(err) });
}
