import type { JSX } from 'preact';
import { Button, TextField, useToast } from '../../../components';
import { useT } from '../../../i18n/i18n';
import { rpc } from '../../../rpc/rpcClient';
import { Field } from './parts';
import { findLinkProblem } from './ticketLogic';
import { PreviewButton } from './ticketPreview';

interface MarkdownFieldProps {
  readonly label: string;
  readonly previewTitle: string;
  readonly placeholder: string;
  readonly value: string;
  readonly rows: number;
  readonly onInput: (value: string) => void;
}

export function MarkdownField({ label, previewTitle, placeholder, value, rows, onInput }: MarkdownFieldProps): JSX.Element {
  return (
    <Field label={label} actions={<PreviewButton title={previewTitle} source={value} />}>
      <TextField multiline rows={rows} value={value} ariaLabel={label} onInput={onInput} placeholder={placeholder} />
    </Field>
  );
}

export function LinkField({ value, onInput }: { readonly value: string; readonly onInput: (value: string) => void }): JSX.Element {
  const t = useT();
  const toast = useToast();
  const problem = findLinkProblem(value);
  const url = value.trim();
  const open = async (): Promise<void> => {
    try {
      await rpc.call('native.openExternal', { url });
    } catch (error) {
      toast.error(error);
    }
  };
  return (
    <Field label={t('vsc.settings.link')}>
      <div class="gw-set-link">
        <TextField value={value} ariaLabel={t('vsc.settings.link')} onInput={onInput} placeholder="https://" />
        <Button icon="link-external" label={t('vsc.settings.openLink')} disabled={url === '' || problem !== undefined} onClick={open} />
      </div>
      {problem !== undefined && <span class="gw-set-field-error" role="alert">{t(`vsc.settings.linkProblem.${problem}`)}</span>}
    </Field>
  );
}
