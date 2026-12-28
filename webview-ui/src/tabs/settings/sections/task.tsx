import type { WorkspaceContext } from '@api-types';
import type { JSX } from 'preact';
import { getContext } from '../../../api/preplanning';
import { putContext, searchPaths } from '../../../api/settings';
import { Button, ChipInput, CodeRef, Collapsible, ResourceView, TextField, Toolbar, useDialogs, useToast } from '../../../components';
import { TICKET_NAME_ANCHOR } from '@shared/navigation';
import { useT } from '../../../i18n/i18n';
import { rpc } from '../../../rpc/rpcClient';
import { useMutation, useResource, useStore, useWorkspaceState } from '../../../store/hooks';
import type { SettingsSectionModule } from '../../types';
import { Field, SectionShell, SubSection, useDraft } from './parts';
import { SETTINGS_MESSAGES } from './settingsMessages';
import { LinkField, MarkdownField } from './ticketFields';
import { changedContextFields, findLinkProblem } from './ticketLogic';
import { useStartClaude } from './useStartClaude';

const TICKET_ROWS = 8;
const NOTES_ROWS = 5;
const TOPICS_AFTER_SAVE = ['context'] as const;

function ClaudeActions(): JSX.Element {
  const t = useT();
  const toast = useToast();
  const workingDir = useWorkspaceState().working_dir;
  const attempt = async (action: () => Promise<unknown>, successMessage?: string): Promise<void> => {
    try {
      await action();
      if (successMessage !== undefined) {
        toast.success(successMessage);
      }
    } catch (error) {
      toast.error(error);
    }
  };
  const start = useStartClaude();
  return (
    <Toolbar align="start">
      <Button variant="primary" icon="play" label={t('vsc.settings.startClaude')} onClick={start} />
      <Button icon="debug-continue" label={t('buttons.resume')} onClick={() => attempt(() => rpc.call('native.resumeClaude', {}))} />
      <Button icon="folder-opened" label={t('vsc.settings.openWorktree')} onClick={() => attempt(() => rpc.call('native.openWorktree', {}))} />
      <Button
        icon="copy"
        label={t('vsc.settings.copyCd')}
        title={workingDir}
        disabled={workingDir === ''}
        onClick={() => attempt(() => rpc.call('native.copyText', { text: `cd ${workingDir}` }), t('vsc.settings.copiedCd'))}
      />
    </Toolbar>
  );
}

function ContextForm({ data }: { readonly data: WorkspaceContext }): JSX.Element {
  const t = useT();
  const [draft, setDraft] = useDraft(data);
  const isTicketNameTargeted = useStore((s) => s.nav.anchor === TICKET_NAME_ANCHOR);
  const save = useMutation(putContext, { invalidates: TOPICS_AFTER_SAVE, successToast: t('messages.contextSaved') });
  const refs = draft.refs;
  const update = changedContextFields(data, draft);
  // An older panel ignores unknown keys and still answers ok, so notes typed there would be lost.
  const hasNotesSupport = data.notes !== undefined;
  const isSavable = Object.keys(update).length > 0 && findLinkProblem(update.link ?? '') === undefined;
  const submit = async (): Promise<void> => {
    await save.run(update);
  };
  const openableRefs = refs.filter((ref) => !ref.endsWith('/'));
  return (
    <div class="gw-set-form">
      <div class="gw-set-grid">
        <Field label={t('labels.ticketId')}>
          <TextField value={draft.ticket_id} onInput={() => undefined} disabled ariaLabel={t('labels.ticketId')} />
        </Field>
        <Field label={t('labels.ticketName')}>
          <TextField autoFocus={isTicketNameTargeted} value={draft.ticket_name} ariaLabel={t('labels.ticketName')} onInput={(value) => setDraft({ ...draft, ticket_name: value })} placeholder={t('placeholders.enterTicketName')} />
        </Field>
      </div>
      <MarkdownField
        label={t('vsc.settings.ticket')}
        previewTitle={t('vsc.settings.previewTicket')}
        placeholder={t('placeholders.describeTask')}
        rows={TICKET_ROWS}
        value={draft.context}
        onInput={(value) => setDraft({ ...draft, context: value })}
      />
      {hasNotesSupport ? (
        <>
          <MarkdownField
            label={t('vsc.settings.notes')}
            previewTitle={t('vsc.settings.previewNotes')}
            placeholder={t('vsc.settings.notesPlaceholder')}
            rows={NOTES_ROWS}
            value={draft.notes ?? ''}
            onInput={(value) => setDraft({ ...draft, notes: value })}
          />
          <LinkField value={draft.link ?? ''} onInput={(value) => setDraft({ ...draft, link: value })} />
        </>
      ) : (
        <p class="gw-set-desc">{t('vsc.settings.updatePanelForNotes')}</p>
      )}
      <Field label={t('labels.fileDirectoryReferences')}>
        <ChipInput
          values={refs}
          suggest={searchPaths}
          placeholder={t('placeholders.searchFilesAndDirs')}
          onAdd={(value) => setDraft({ ...draft, refs: [...refs, value] })}
          onRemove={(value) => setDraft({ ...draft, refs: refs.filter((ref) => ref !== value) })}
        />
        {openableRefs.length > 0 && (
          <div class="gw-set-refs">{openableRefs.map((ref) => <CodeRef key={ref} path={ref} />)}</div>
        )}
      </Field>
      <Toolbar align="end">
        <Button variant="primary" icon="save" label={t('buttons.saveContext')} busy={save.pending} disabled={!isSavable} onClick={submit} />
      </Toolbar>
    </div>
  );
}

function RawContext({ data }: { readonly data: WorkspaceContext }): JSX.Element {
  const t = useT();
  const { ticket_id, ticket_name, context, notes, link, refs } = data;
  const hasContent = [ticket_name, context, notes, link].some(Boolean) || refs.length > 0;
  const raw = JSON.stringify({ ticket_id, ticket_name, context, notes, link, refs }, null, 2);
  return (
    <Collapsible summary={t('cards.savedContextRaw')} persistKey="settings.task.raw">
      <pre class="gw-set-raw">{hasContent ? raw : t('vsc.settings.contextRawEmpty')}</pre>
    </Collapsible>
  );
}

function TaskSection({ active }: { readonly active: boolean }): JSX.Element {
  const t = useT();
  const context = useResource('context', 'task', getContext, { active, refetchOnState: false });
  return (
    <SectionShell sectionKey="task" scope="workspace">
      <SubSection title={t('labels.claude')}>
        <ClaudeActions />
      </SubSection>
      <SubSection saveMode="form">
        <ResourceView resource={context}>
          {(data) => (
            <>
              <ContextForm data={data} />
              <RawContext data={data} />
            </>
          )}
        </ResourceView>
      </SubSection>
    </SectionShell>
  );
}

export const taskSection: SettingsSectionModule = {
  id: 'task',
  titleKey: 'settings.nav.task',
  order: 10,
  messages: SETTINGS_MESSAGES,
  Component: TaskSection,
};
