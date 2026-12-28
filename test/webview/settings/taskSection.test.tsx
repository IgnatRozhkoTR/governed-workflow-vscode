// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage: vi.fn(), getState: () => undefined, setState: vi.fn() }));

const putContext = vi.fn();
const call = vi.hoisted(() => vi.fn(async () => undefined));
const SAVED = vi.hoisted(() => ({ ticket_id: 'feature/x', ticket_name: 'Fix login', context: 'Long description', notes: 'My notes', link: 'https://shop.example/SHOP-1', refs: ['src/a.ts'], discussions: [] }));
const served = vi.hoisted(() => ({ value: undefined as object | undefined }));

vi.mock('../../../webview-ui/src/api/settings', () => ({ putContext: (update: unknown) => putContext(update), searchPaths: vi.fn() }));
vi.mock('../../../webview-ui/src/rpc/rpcClient', () => ({ rpc: { call }, RpcError: class extends Error {} }));
vi.mock('../../../webview-ui/src/api/preplanning', () => ({ getContext: vi.fn() }));
vi.mock('../../../webview-ui/src/tabs/settings/sections/useStartClaude', () => ({ useStartClaude: () => vi.fn() }));
const navAnchor = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock('../../../webview-ui/src/store/hooks', () => ({
  useWorkspaceState: () => ({ working_dir: '/w' }),
  useStore: (select: (state: unknown) => unknown) => select({ nav: { tab: 'settings', anchor: navAnchor.value } }),
  useResource: () => ({
    data: served.value ?? SAVED,
    error: undefined,
    loading: false,
    reload: vi.fn(),
  }),
  useMutation: (fn: (...args: unknown[]) => Promise<unknown>) => ({ run: (...args: unknown[]) => fn(...args), pending: false }),
}));

const { taskSection } = await import('../../../webview-ui/src/tabs/settings/sections/task');

afterEach(() => {
  navAnchor.value = undefined;
  served.value = undefined;
  cleanup();
  vi.clearAllMocks();
});

function fieldByLabel(label: string): HTMLInputElement | HTMLTextAreaElement {
  return screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;
}

const TICKET = 'vsc.settings.ticket';
const NOTES = 'vsc.settings.notes';
const LINK = 'vsc.settings.link';

function renderSection(): void {
  const Section = taskSection.Component;
  render(<Section active />);
}

function type(label: string, value: string): void {
  fireEvent.input(fieldByLabel(label), { target: { value } });
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: /buttons.saveContext/ }) as HTMLButtonElement;
}

// Server panels older than the ticket split answer without the notes and link keys.
function serveOldPanel(): void {
  const { notes, link, ...old } = SAVED;
  served.value = old;
}

describe('task settings section', () => {
  it('render_shouldFocusTicketName_whenNavTargetsTheTicketNameAnchor', () => {
    navAnchor.value = 'ticket-name';
    const Section = taskSection.Component;
    render(<Section active />);

    expect(document.activeElement).toBe(fieldByLabel('labels.ticketName'));
  });

  it('render_shouldNotFocusTicketName_whenNavHasNoAnchor', () => {
    const Section = taskSection.Component;
    render(<Section active />);

    expect(document.activeElement).not.toBe(fieldByLabel('labels.ticketName'));
  });

  it('render_shouldLoadEachValueIntoItsOwnField', () => {
    renderSection();

    expect(fieldByLabel('labels.ticketName').value).toBe('Fix login');
    expect(fieldByLabel(TICKET).value).toBe('Long description');
    expect(fieldByLabel(NOTES).value).toBe('My notes');
    expect(fieldByLabel(LINK).value).toBe('https://shop.example/SHOP-1');
  });

  it('save_shouldBeDisabled_whenNothingChanged', () => {
    renderSection();

    expect(saveButton().disabled).toBe(true);
  });

  it.each([
    ['labels.ticketName', 'ticket_name', 'New name'],
    [TICKET, 'context', 'New ticket'],
    [NOTES, 'notes', ''],
    [LINK, 'link', 'http://shop.example/2'],
  ])('save_shouldSendOnlyTheChangedField_%s', (label, key, value) => {
    renderSection();

    type(label, value);
    fireEvent.click(saveButton());

    expect(putContext).toHaveBeenCalledWith({ [key]: value });
  });

  it('render_shouldOfferOnlyTheTicketWithAnUpdateHint_whenPanelHasNoNotesKey', () => {
    serveOldPanel();
    renderSection();

    expect(fieldByLabel(TICKET).value).toBe('Long description');
    expect(screen.queryByLabelText(NOTES)).toBeNull();
    expect(screen.queryByLabelText(LINK)).toBeNull();
    expect(screen.getByText('vsc.settings.updatePanelForNotes')).toBeTruthy();
  });

  it('save_shouldNeverSendNotesOrLink_whenPanelIsOld', () => {
    serveOldPanel();
    renderSection();

    type(TICKET, 'New ticket');
    fireEvent.click(saveButton());

    expect(putContext).toHaveBeenCalledWith({ context: 'New ticket' });
  });

  it('link_shouldShowErrorAndBlockSaveAndOpen_whenNotAWebUrl', () => {
    renderSection();

    type(LINK, 'javascript:alert(1)');

    expect(screen.getByRole('alert').textContent).toBe('vsc.settings.linkProblem.invalid');
    expect(saveButton().disabled).toBe(true);
    expect((screen.getByRole('button', { name: /vsc.settings.openLink/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('openLink_shouldOpenTheTrimmedUrlThroughTheHost', () => {
    renderSection();

    type(LINK, '  https://shop.example/3  ');
    fireEvent.click(screen.getByRole('button', { name: /vsc.settings.openLink/ }));

    expect(call).toHaveBeenCalledWith('native.openExternal', { url: 'https://shop.example/3' });
  });

  it('preview_shouldShowUnsavedTextAndCloseOnEscape', async () => {
    renderSection();
    type(NOTES, '**draft** note');
    const trigger = screen.getAllByRole('button', { name: /vsc.settings.preview/ })[1] as HTMLButtonElement;
    trigger.focus();

    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog');

    await vi.waitFor(() => expect(dialog.querySelector('strong')?.textContent).toBe('draft'));
    await vi.waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
    expect(putContext).not.toHaveBeenCalled();
  });
});
