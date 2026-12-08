export default function DownloadScreen({ progress, totalPool }) {
  const loadedMb = (progress.loaded / (1024 * 1024)).toFixed(2)
  const totalMb = progress.total > 0 ? (progress.total / (1024 * 1024)).toFixed(2) : null

  return (
    <div className="download-screen">
      <div className="download-card" role="status" aria-live="polite">
        <div className="download-header">
          <div className="download-spinner" aria-hidden="true" />
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>
              Mengunduh Indeks Pemain
            </div>
            <div style={{ fontSize: 13, color: 'var(--ink-on-dark-muted)' }}>
              Memuat data valuasi dan kemiripan {totalPool.toLocaleString('id-ID')} pemain…
            </div>
          </div>
        </div>

        <div className="download-track">
          {progress.pct != null ? (
            <div className="download-fill" style={{ width: `${progress.pct}%` }} />
          ) : (
            <div className="download-indeterminate" />
          )}
        </div>

        <div className="download-meta tabular">
          <span>{totalMb ? `${loadedMb} MB / ${totalMb} MB` : `${loadedMb} MB diunduh`}</span>
          <span>{progress.pct != null ? `${progress.pct}%` : 'Mengunduh…'}</span>
        </div>
      </div>
    </div>
  )
}
