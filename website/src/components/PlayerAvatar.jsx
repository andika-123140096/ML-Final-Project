import { useState } from 'react'
import { getInitials } from '../utils/format'

export function PlayerAvatar({ player, size = 'md' }) {
  const [failedId, setFailedId] = useState(null)
  const photoSrc = player?.photo
  const showImage = Boolean(photoSrc) && failedId !== player?.sofifa_id

  return (
    <div className={`avatar avatar-${size}`}>
      {showImage ? (
        <img
          src={photoSrc}
          alt={player.short_name}
          loading="lazy"
          onError={() => setFailedId(player?.sofifa_id)}
        />
      ) : (
        <span className="avatar-fallback">{getInitials(player?.short_name)}</span>
      )}
    </div>
  )
}

export function SpotlightPortrait({ player }) {
  const [failedId, setFailedId] = useState(null)
  const showImage = Boolean(player?.photo) && failedId !== player?.sofifa_id

  return (
    <div className="portrait-frame">
      {showImage ? (
        <img
          src={player.photo}
          alt={player.short_name}
          onError={() => setFailedId(player?.sofifa_id)}
        />
      ) : (
        <span className="avatar-fallback" style={{ fontSize: 28, color: '#94a3b8' }}>
          {getInitials(player?.short_name)}
        </span>
      )}
    </div>
  )
}
