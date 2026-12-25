import { useSession } from '../data/session';
import { Lock, RecoveryCode, Setup } from './Gate';
export function Gate() { const s = useSession(); return <div className="app gated">{s.phase === 'loading' ? null : s.recovery ? <RecoveryCode code={s.recovery} /> : s.phase === 'locked' ? <Lock /> : <Setup />}</div>; }
