// @vitest-environment happy-dom
// Conversion itself is verified in Chromium: happy-dom's XML parser is not reliable enough for it.
import { describe, expect, it } from 'vitest';
import { renderUntrustedMarkdown } from '../../../webview-ui/src/lib/markdown';

function renderToElement(source: string): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = renderUntrustedMarkdown(source);
  return container;
}

const hrefs = (element: HTMLElement): (string | null)[] => Array.from(element.querySelectorAll('a'), (link) => link.getAttribute('href'));

// The contract's XSS example after conversion, plus raw HTML the converter is expected never to emit.
const XSS_MARKDOWN = [
  '**Onclick:** alert(0)', '*Image:* image (x)', '&lt;script>alert(2)&lt;/script>',
  'click (javascript:alert(3)) [md](javascript:alert(4)) &lt;svg onload=alert(5)>',
  '<img src=x onerror=alert(6)><script>alert(7)</script>', '[entity](javascript&#58;alert(8)) [data](data:text/html,x) [command](command:workbench.x)',
].join('\n\n');

describe('renderUntrustedMarkdown', () => {
  it('render_shouldProduceNoActiveContent_whenGivenAnXssAttempt', () => {
    const element = renderToElement(XSS_MARKDOWN);

    expect(element.querySelector('script, img, svg, a, iframe, form')).toBeNull();
    expect(element.querySelector('[onclick], [onerror], [onload]')).toBeNull();
    expect(element.textContent).toContain('<script>alert(2)</script>');
  });

  it('render_shouldKeepOnlyWebAndMailLinks', () => {
    const element = renderToElement('[a](https://shop.example) [b](mailto:a@shop.example) [c](src/a.ts) [d](#top) [e](http:5) www.shop.example');

    expect(hrefs(element)).toEqual(['https://shop.example', 'mailto:a@shop.example', 'http://www.shop.example']);
    expect(element.textContent).toContain('c d e');
  });

  it('render_shouldTurnWebImagesIntoLinksAndDropOtherImages', () => {
    const element = renderToElement('![chart](https://shop.example/c.png) ![local](file.png) [![badge](https://shop.example/b.png)](https://shop.example)');

    expect(element.querySelector('img')).toBeNull();
    expect(hrefs(element)).toEqual(['https://shop.example/c.png', 'https://shop.example']);
    expect(element.textContent).toContain('local');
  });

  it('render_shouldBreakOnSingleNewlinesAndRenderTablesAndStrikethrough', () => {
    const element = renderToElement('one\ntwo ~~old~~\n\n| a |\n| --- |\n| b |');

    expect(element.querySelector('br')).not.toBeNull();
    expect(element.querySelector('del')?.textContent).toBe('old');
    expect(element.querySelector('table td')?.textContent).toBe('b');
  });
});
