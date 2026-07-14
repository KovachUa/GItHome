import { useState, useEffect } from 'react';
import { Shield, ShieldCheck, Loader2 } from 'lucide-react';
import { User } from './types';
import { LandingView } from './components/LandingView';
import { AuthView } from './components/AuthView';
import { DashboardView } from './components/DashboardView';

function App() {
  const [view, setView] = useState<'landing' | 'auth' | 'dashboard'>('landing');
  
  // App Global State
  const [user, setUser] = useState<User | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(
    localStorage.getItem('githome_session')
  );
  const [fetchingUser, setFetchingUser] = useState(true);

  // Auto-login checking on mount
  useEffect(() => {
    async function checkSession() {
      if (!sessionToken) {
        setFetchingUser(false);
        return;
      }
      try {
        const res = await fetch('/api/auth/me', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_token: sessionToken })
        });
        if (res.ok) {
          const data = await res.json();
          setUser(data);
          setView('dashboard');
        } else {
          localStorage.removeItem('githome_session');
          setSessionToken(null);
        }
      } catch (err) {
        console.error('Session check failed:', err);
      } finally {
        setFetchingUser(false);
      }
    }
    checkSession();
  }, [sessionToken]);

  const handleLogout = async () => {
    if (!sessionToken) return;
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_token: sessionToken })
      });
    } catch (err) {
      console.error('Logout request failed:', err);
    } finally {
      localStorage.removeItem('githome_session');
      setSessionToken(null);
      setUser(null);
      setView('landing');
    }
  };

  if (fetchingUser) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', backgroundColor: '#07080b', color: '#fff' }}>
        <Loader2 className="animate-spin" size={48} style={{ color: '#8b5cf6', marginBottom: '1rem' }} />
        <span style={{ fontSize: '1.1rem', fontWeight: 500, color: 'rgba(255, 255, 255, 0.6)' }}>Завантаження сесії GItHome...</span>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <header style={{
        borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        padding: '1rem 2rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        backdropFilter: 'blur(12px)',
        position: 'sticky',
        top: 0,
        zIndex: 10,
        backgroundColor: 'rgba(11, 12, 16, 0.8)'
      }}>
        <div onClick={() => { if(!user) setView('landing'); }} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
          <Shield style={{ color: '#8b5cf6' }} size={28} />
          <span style={{ fontSize: '1.4rem', fontWeight: 700, letterSpacing: '-0.03em', background: 'linear-gradient(to right, #ffffff, #a78bfa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            GItHome
          </span>
        </div>
        <div>
          {view === 'dashboard' && user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#10b981', fontSize: '0.9rem', fontWeight: 600 }}>
                <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: `linear-gradient(135deg, #${user.gpg_fingerprint.substring(0, 3)} 0%, #${user.gpg_fingerprint.substring(user.gpg_fingerprint.length - 3)} 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '14px', fontWeight: 'bold' }}>
                  {user.username.charAt(0).toUpperCase()}
                </div>
                <span>{user.username}</span>
                {user.is_admin && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', backgroundColor: 'rgba(139, 92, 246, 0.15)', color: '#a78bfa', padding: '0.1rem 0.4rem', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid rgba(139, 92, 246, 0.25)' }}>
                    <ShieldCheck size={12} /> Admin
                  </span>
                )}
              </div>

              <button 
                onClick={handleLogout} 
                style={{ background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.15)', color: '#fff', padding: '0.4rem 0.8rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.9rem' }}
              >
                Вийти
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '0.8rem' }}>
              <button 
                onClick={() => setView('auth')} 
                style={{ background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.15)', color: '#fff', padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.9rem' }}
              >
                Увійти
              </button>
              <button 
                onClick={() => setView('auth')} 
                className="btn-primary"
                style={{ fontSize: '0.9rem', padding: '0.5rem 1rem' }}
              >
                Реєстрація
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '3rem 2rem', maxWidth: '1200px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
        
        {view === 'landing' && (
          <LandingView 
            onLoginClick={() => setView('auth')} 
            onRegisterClick={() => setView('auth')} 
          />
        )}

        {view === 'auth' && (
          <AuthView 
            onCancel={() => setView('landing')}
            onLoginSuccess={(token, loggedInUser) => {
              localStorage.setItem('githome_session', token);
              setSessionToken(token);
              setUser(loggedInUser);
              setView('dashboard');
            }} 
          />
        )}

        {view === 'dashboard' && user && sessionToken && (
          <DashboardView user={user} sessionToken={sessionToken} />
        )}

      </main>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', padding: '1.5rem', textAlign: 'center', color: 'rgba(255, 255, 255, 0.4)', fontSize: '0.85rem', lineHeight: '1.5' }}>
        <div>
          &copy; 2026 GItHome. Побудовано з максимальною турботою про приватність та безпеку. Kovach <strong>Інженер та Архітектор</strong> <a href="https://cyboot.in.ua" target="_blank" rel="noopener noreferrer" style={{ color: '#a78bfa', textDecoration: 'none' }}>CYBOOT</a>, Gemeni AI Antigravity — <strong>Кодер</strong>.
        </div>
      </footer>
    </div>
  );
}

export default App;
