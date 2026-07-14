import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle, Terminal, Clipboard, Check, Loader2 } from 'lucide-react';
import { User } from '../types';

interface AuthViewProps {
  onLoginSuccess: (token: string, user: User) => void;
  onCancel: () => void;
}

export function AuthView({ onLoginSuccess, onCancel }: AuthViewProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  
  // Registration State
  const [regUsername, setRegUsername] = useState('');
  const [regGpgKey, setRegGpgKey] = useState('');
  const [regSuccessMessage, setRegSuccessMessage] = useState('');

  // Login State
  const [loginUsername, setLoginUsername] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [challengeText, setChallengeText] = useState<string | null>(null);
  const [loginFingerprint, setLoginFingerprint] = useState<string | null>(null);
  const [signature, setSignature] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedChallenge, setCopiedChallenge] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setRegSuccessMessage('');

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: regUsername,
          public_gpg_key: regGpgKey
        })
      });

      const data = await res.json();

      if (res.ok) {
        setRegSuccessMessage(`Користувача "${data.username}" успішно створено! Тепер ви можете увійти.`);
        setLoginUsername(data.username);
        setAuthMode('login');
        setRegUsername('');
        setRegGpgKey('');
      } else {
        setError(data.error || 'Помилка реєстрації');
      }
    } catch (err) {
      setError('Не вдалося з\'єднатися з сервером');
    } finally {
      setLoading(false);
    }
  };

  const handleGetChallenge = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!loginUsername) {
      setError('Введіть нікнейм для входу');
      return;
    }

    setLoading(true);
    setError(null);
    setChallengeId(null);
    setChallengeText(null);

    try {
      const res = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername })
      });

      const data = await res.json();

      if (res.ok) {
        setChallengeId(data.challenge_id);
        setChallengeText(data.challenge_text);
        setLoginFingerprint(data.gpg_fingerprint);
      } else {
        setError(data.error || 'Користувача не знайдено');
      }
    } catch (err) {
      setError('Не вдалося отримати челендж');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId || !signature) {
      setError('Необхідно отримати челендж та вставити підпис');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge_id: challengeId,
          signature: signature
        })
      });

      const data = await res.json();

      if (res.ok) {
        onLoginSuccess(data.session_token, data.user);
      } else {
        setError(data.error || 'Вхід не вдався');
      }
    } catch (err) {
      setError('Помилка автентифікації');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyChallengeCommand = () => {
    if (!challengeText) return;
    const command = `echo "${challengeText}" | gpg --local-user ${loginFingerprint || loginUsername} --clear-sign`;
    navigator.clipboard.writeText(command);
    setCopiedChallenge(true);
    setTimeout(() => setCopiedChallenge(false), 2000);
  };

  return (
    <section style={{ maxWidth: '600px', margin: '2rem auto', width: '100%', background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '16px', padding: '2.5rem', boxSizing: 'border-box' }}>
      
      {/* Mode Switcher */}
      <div style={{ display: 'flex', background: 'rgba(255,255,255,0.03)', borderRadius: '8px', padding: '0.2rem', border: '1px solid rgba(255,255,255,0.06)', marginBottom: '2rem' }}>
        <button 
          type="button" 
          onClick={() => { setAuthMode('login'); setError(null); setRegSuccessMessage(''); }}
          style={{ flex: 1, background: authMode === 'login' ? 'rgba(139, 92, 246, 0.15)' : 'transparent', border: 'none', color: '#fff', padding: '0.6rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, transition: 'background 0.2s' }}
        >
          Вхід
        </button>
        <button 
          type="button" 
          onClick={() => { setAuthMode('register'); setError(null); setRegSuccessMessage(''); }}
          style={{ flex: 1, background: authMode === 'register' ? 'rgba(139, 92, 246, 0.15)' : 'transparent', border: 'none', color: '#fff', padding: '0.6rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, transition: 'background 0.2s' }}
        >
          Реєстрація
        </button>
      </div>

      {/* Error alerts */}
      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)', color: '#ef4444', padding: '0.8rem 1rem', borderRadius: '8px', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Success alerts */}
      {regSuccessMessage && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', backgroundColor: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.25)', color: '#10b981', padding: '0.8rem 1rem', borderRadius: '8px', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
          <ShieldCheck size={18} style={{ flexShrink: 0 }} />
          <span>{regSuccessMessage}</span>
        </div>
      )}

      {/* REGISTER MODE */}
      {authMode === 'register' && (
        <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.5rem' }}>
              Нікнейм користувача (Username):
            </label>
            <input 
              type="text" 
              value={regUsername}
              onChange={(e) => setRegUsername(e.target.value)}
              placeholder="Наприклад: ivan_githome" 
              style={{ width: '100%', padding: '0.8rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '1rem', boxSizing: 'border-box' }}
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.5rem' }}>
              Публічний GPG-ключ (вставте текст ключа):
            </label>
            <textarea 
              value={regGpgKey}
              onChange={(e) => setRegGpgKey(e.target.value)}
              placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----&#10;..."
              rows={8}
              style={{ width: '100%', padding: '0.8rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.9rem', fontFamily: 'monospace', boxSizing: 'border-box' }}
              required
            />
            <div style={{ marginTop: '0.4rem', fontSize: '0.8rem', color: 'rgba(255,255,255,0.45)' }}>
              💡 Для тестів запустіть скрипт <code style={{ color: '#a78bfa' }}>./generate_test_key.sh</code> у вашому терміналі, щоб отримати готовий ключ.
            </div>
          </div>

          <div style={{ display: 'flex', gap: '1rem' }}>
            <button type="button" onClick={onCancel} style={{ flex: 1, background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', padding: '0.8rem', borderRadius: '8px', cursor: 'pointer' }}>Назад</button>
            <button type="submit" disabled={loading} className="btn-primary" style={{ flex: 2, padding: '0.8rem', fontSize: '1.1rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}>
              {loading ? <Loader2 className="animate-spin" size={20} /> : 'Зареєструватися'}
            </button>
          </div>
        </form>
      )}

      {/* LOGIN MODE */}
      {authMode === 'login' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {!challengeId ? (
            // Step 1: Request Challenge
            <form onSubmit={(e) => { e.preventDefault(); }} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.5rem' }}>
                  Введіть ваш нікнейм (Username):
                </label>
                <input 
                  type="text" 
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="Наприклад: ivan_githome" 
                  style={{ width: '100%', padding: '0.8rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '1rem', boxSizing: 'border-box' }}
                  required
                />
              </div>
              <div style={{ display: 'flex', gap: '1rem' }}>
                <button type="button" onClick={onCancel} style={{ flex: 1, background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', padding: '0.8rem', borderRadius: '8px', cursor: 'pointer' }}>Назад</button>
                <button 
                  type="button" 
                  onClick={handleGetChallenge} 
                  disabled={loading || !loginUsername}
                  className="btn-primary" 
                  style={{ flex: 2, padding: '0.8rem', fontSize: '1.1rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}
                >
                  {loading ? <Loader2 className="animate-spin" size={20} /> : 'Отримати челендж'}
                </button>
              </div>
            </form>
          ) : (
            // Step 2: Display command and receive signature
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span style={{ fontSize: '0.8rem', color: '#8b5cf6', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <Terminal size={14} /> Скопіюйте та виконайте команду в терміналі:
                  </span>
                  <button 
                    type="button" 
                    onClick={handleCopyChallengeCommand}
                    style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem' }}
                  >
                    {copiedChallenge ? <Check size={14} style={{ color: '#10b981' }} /> : <Clipboard size={14} />} 
                    {copiedChallenge ? 'Скопійовано!' : 'Копіювати'}
                  </button>
                </div>
                <code style={{ fontSize: '0.9rem', color: '#06b6d4', wordBreak: 'break-all', fontFamily: 'monospace' }}>
                  echo "{challengeText}" | gpg --local-user {loginFingerprint || loginUsername} --clear-sign
                </code>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.5rem' }}>
                  Вставте підписаний PGP-блок (Clearsigned Message) нижче:
                </label>
                <textarea 
                  value={signature}
                  onChange={(e) => setSignature(e.target.value)}
                  placeholder="-----BEGIN PGP SIGNED MESSAGE-----&#10;..."
                  rows={8}
                  style={{ width: '100%', padding: '0.8rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.9rem', fontFamily: 'monospace', boxSizing: 'border-box' }}
                  required
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem' }}>
                <button 
                  type="button" 
                  onClick={() => { setChallengeId(null); setChallengeText(null); setSignature(''); }}
                  style={{ flex: 1, background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', padding: '0.8rem', borderRadius: '8px', cursor: 'pointer', fontSize: '1rem', fontWeight: 600 }}
                >
                  Назад
                </button>
                <button 
                  type="submit" 
                  disabled={loading || !signature}
                  className="btn-primary" 
                  style={{ flex: 2, padding: '0.8rem', fontSize: '1rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}
                >
                  {loading ? <Loader2 className="animate-spin" size={20} /> : 'Підтвердити підпис'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
