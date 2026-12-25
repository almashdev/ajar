// Shown at once while the page's data is read, in the shape of the page: the title and search line, the list and the map beside
// it. As tall as the screen, so the footer does not come into view and jump away again.
export default function Loading() {
  return (
    <div className="wrap wrap--feed sk-search" role="status" aria-label="Loading">
      <span className="sk title" /><span className="sk row" />
      <div className="mapsearch" aria-hidden="true"><div>{[0, 1, 2, 3].map((i) => <span key={i} className="sk sk-item" />)}</div><div className="map" /></div>
    </div>
  );
}
