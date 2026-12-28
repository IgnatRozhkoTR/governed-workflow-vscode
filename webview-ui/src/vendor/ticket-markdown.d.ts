// ticket-markdown.js is vendored unchanged from the governed-workflow repository,
// admin-panel/frontend/js/ticket-markdown.js, so both clients preview tickets identically.
// Update it by copying the file again; never edit it here.
export interface TicketConversion {
  readonly format: 'markdown' | 'xml';
  readonly notice: null | 'malformed' | 'entities' | 'too_deep';
  readonly markdown: string;
}

declare const TicketMarkdown: { convert(source: string): TicketConversion };
export default TicketMarkdown;
