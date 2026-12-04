import type { Avatar as AvatarT } from '../api';
import { ACCESSORIES, BASES, BGS, randomAlias, randomAvatar } from '../fun';

export function Avatar({ avatar, size = 64 }: { avatar: AvatarT; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="avatar" className="avatar">
      <circle cx="50" cy="50" r="48" fill={avatar.bg} stroke="rgba(0,0,0,.15)" strokeWidth="2" />
      <text x="50" y="50" fontSize="54" textAnchor="middle" dominantBaseline="central">
        {avatar.base}
      </text>
      {avatar.accessory && (
        <text x="74" y="26" fontSize="30" textAnchor="middle" dominantBaseline="central">
          {avatar.accessory}
        </text>
      )}
    </svg>
  );
}

interface Props {
  alias: string;
  avatar: AvatarT;
  onChange: (v: { alias: string; avatar: AvatarT }) => void;
}

/** Playful editor: dice button randomizes alias + avatar; tap-to-pick animal, accessory and color. */
export function AvatarBuilder({ alias, avatar, onChange }: Props) {
  const set = (patch: Partial<AvatarT>) => onChange({ alias, avatar: { ...avatar, ...patch } });
  return (
    <div className="builder">
      <div className="builder-preview">
        <div key={avatar.base + avatar.accessory + avatar.bg} className="pop">
          <Avatar avatar={avatar} size={120} />
        </div>
        <input
          className="alias-input"
          value={alias}
          maxLength={24}
          minLength={2}
          aria-label="Alias"
          onChange={(e) => onChange({ alias: e.target.value, avatar })}
        />
        <div className="row">
          <button type="button" className="btn dice" onClick={() => onChange({ alias: randomAlias(), avatar: randomAvatar() })}>
            🎲 Surprise me!
          </button>
          <button type="button" className="btn ghost" onClick={() => onChange({ alias: randomAlias(), avatar })}>
            🔀 New name
          </button>
        </div>
      </div>
      <div className="pickers">
        <div className="picker">
          {BASES.map((b) => (
            <button type="button" key={b} className={'chip' + (b === avatar.base ? ' on' : '')} onClick={() => set({ base: b })}>
              {b}
            </button>
          ))}
        </div>
        <div className="picker">
          {ACCESSORIES.map((a) => (
            <button type="button" key={a || 'none'} className={'chip' + (a === avatar.accessory ? ' on' : '')} onClick={() => set({ accessory: a })}>
              {a || '∅'}
            </button>
          ))}
        </div>
        <div className="picker">
          {BGS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={`color ${c}`}
              className={'chip swatch' + (c === avatar.bg ? ' on' : '')}
              style={{ background: c }}
              onClick={() => set({ bg: c })}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
