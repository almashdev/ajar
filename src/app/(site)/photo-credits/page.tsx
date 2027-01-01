import { Page } from '@/features/site/Page';
import { photoCredits } from '@/features/examples/match';

// Who took the example photos of data/examples.json, as their licences ask. Linked from the credit under an example photo.
export const metadata = { title: 'Photo credits | Ajar', robots: { index: false, follow: true } };
const deed = (licence: string) => { const by = /^CC BY (\d\.\d)$/.exec(licence); return by ? `https://creativecommons.org/licenses/by/${by[1]}/` : /^CC0/.test(licence) ? 'https://creativecommons.org/publicdomain/zero/1.0/' : null; };
export default function PhotoCredits() {
  const list = photoCredits();
  return (
    <Page title="Photo credits" path="/photo-credits" lead="An item with no picture of its own shows an example of its kind. These people made the example photos. Each one is cropped and resized.">
      {list.length ? <ul>{list.map((c) => { const url = deed(c.licence); return (
        <li key={c.small}>{c.source ? <a href={c.source} rel="noopener nofollow" target="_blank">{`${c.kind.charAt(0).toUpperCase()}${c.kind.slice(1)} photo`}</a> : `${c.kind.charAt(0).toUpperCase()}${c.kind.slice(1)} photo`}, by {c.author}, {url ? <a href={url} rel="noopener nofollow" target="_blank">{c.licence}</a> : c.licence}</li>
      ); })}</ul> : <p>Every example picture on Ajar today is Ajar&rsquo;s own drawing.</p>}
    </Page>
  );
}
