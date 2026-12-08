import Navbar from './Navbar'

export default function PageLayout({ stageContent = null, loading = false, children }) {
  return (
    <div>
      <div className="stage-wrapper">
        <div className="stage-inner">
          <Navbar />
          {loading && <div className="inline-loading-bar" aria-label="Mengunduh detail pemain" />}
          {stageContent}
        </div>
      </div>

      <main className="workspace-body">{children}</main>
    </div>
  )
}
