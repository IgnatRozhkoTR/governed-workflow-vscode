import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { Button, Dialog, ErrorBanner, Markdown } from '../../../components';
import { useT } from '../../../i18n/i18n';
import TicketMarkdown from '../../../vendor/ticket-markdown.js';

interface PreviewProps {
  readonly title: string;
  readonly source: string;
}

function PreviewContent({ source }: { readonly source: string }): JSX.Element {
  const t = useT();
  const conversion = useMemo(() => TicketMarkdown.convert(source), [source]);
  if (source.trim() === '') {
    return <p>{t('vsc.settings.previewEmpty')}</p>;
  }
  return (
    <>
      {conversion.notice !== null && <ErrorBanner error={new Error(t(`vsc.settings.previewNotice.${conversion.notice}`))} />}
      <Markdown source={conversion.markdown} untrusted />
    </>
  );
}

export function PreviewButton({ title, source }: PreviewProps): JSX.Element {
  const t = useT();
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" icon="open-preview" label={t('vsc.settings.preview')} title={title} onClick={() => setOpen(true)} />
      <Dialog open={isOpen} title={title} size="full" onClose={() => setOpen(false)}>
        {/* Focusable so the keyboard can scroll the preview as soon as it opens. */}
        <div class="gw-set-preview" tabIndex={0} data-autofocus>
          <PreviewContent source={source} />
        </div>
      </Dialog>
    </>
  );
}
