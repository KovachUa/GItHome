import React, { useState, useEffect } from 'react';
import { Loader2, Globe, Lock, UserCheck, Trash2 } from 'lucide-react';
import { User, Repository } from '../types';
import { RepositoryView } from './RepositoryView';

interface DashboardViewProps {
  user: User;
  sessionToken: string;
}

export function DashboardView({ user, sessionToken }: DashboardViewProps) {
  const [activeTab] = useState<'all' | 'public' | 'private' | 'mirror' | 'profile'>('all');
  const [repos, setRepos] = useState<Repository[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null);
  
  // Repository Creation State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [newRepoMirrorUrl, setNewRepoMirrorUrl] = useState('');
  const [newRepoInitReadme, setNewRepoInitReadme] = useState(false);
  const [newRepoLicense, setNewRepoLicense] = useState('');
  const [loading, setLoading] = useState(false);

  // SSH Keys State
  const [sshKeys, setSshKeys] = useState<any[]>([]);
  const [newSshKeyTitle, setNewSshKeyTitle] = useState('');
  const [newSshKeyPayload, setNewSshKeyPayload] = useState('');
  const [savingSshKey, setSavingSshKey] = useState(false);

  // Web Sessions State
  const [webSessions, setWebSessions] = useState<any[]>([]);

  useEffect(() => {
    fetchRepos();
  }, [sessionToken]);

  useEffect(() => {
    if (activeTab === 'profile') {
      fetchSshKeys();
      fetchWebSessions();
    }
  }, [activeTab, sessionToken]);

  const fetchRepos = async () => {
    try {
      const res = await fetch('/api/repos', {
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) {
        setRepos(await res.json());
      }
    } catch (err) {
      console.error('Failed to fetch repositories:', err);
    }
  };

  const fetchSshKeys = async () => {
    try {
      const res = await fetch('/api/ssh-keys', {
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) setSshKeys(await res.json());
    } catch (e) {
      console.error(e);
    }
  };

  const fetchWebSessions = async () => {
    try {
      const res = await fetch('/api/auth/sessions', {
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) setWebSessions(await res.json());
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName) return;
    setLoading(true);

    try {
      const res = await fetch('/api/repos', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({
          name: newRepoName,
          description: newRepoDesc || null,
          is_private: newRepoPrivate,
          mirror_url: newRepoMirrorUrl || null,
          init_readme: newRepoInitReadme,
          license: newRepoLicense || null
        })
      });

      const data = await res.json();
      if (res.ok) {
        setRepos([data, ...repos]);
        setShowCreateForm(false);
        setNewRepoName('');
        setNewRepoDesc('');
        setNewRepoPrivate(true);
        setNewRepoMirrorUrl('');
        setNewRepoInitReadme(false);
        setNewRepoLicense('');
      } else {
        alert(data.error || 'Не вдалося створити репозиторій');
      }
    } catch (err) {
      alert('Помилка з\'єднання з сервером');
    } finally {
      setLoading(false);
    }
  };

  const handleAddSshKey = async () => {
    if (!newSshKeyTitle || !newSshKeyPayload) return;
    setSavingSshKey(true);
    try {
      const res = await fetch('/api/ssh-keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({ title: newSshKeyTitle, ssh_key: newSshKeyPayload })
      });
      if (res.ok) {
        setNewSshKeyTitle('');
        setNewSshKeyPayload('');
        fetchSshKeys();
      } else {
        const data = await res.json();
        alert(data.error || 'Помилка збереження ключа');
      }
    } catch (e) {
      alert('Помилка з\'єднання');
    } finally {
      setSavingSshKey(false);
    }
  };

  const handleDeleteSshKey = async (id: string) => {
    if (!confirm('Ви впевнені, що хочете видалити цей SSH-ключ?')) return;
    try {
      const res = await fetch(`/api/ssh-keys/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) fetchSshKeys();
    } catch (e) {
      console.error(e);
    }
  };

  const handleRevokeSession = async (id: string) => {
    if (!confirm('Ви впевнені, що хочете завершити цю сесію?')) return;
    try {
      const res = await fetch(`/api/auth/sessions/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) fetchWebSessions();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteRepo = async (id: string, name: string) => {
    if (!confirm(`Ви впевнені, що хочете видалити репозиторій "${name}"?\nКод буде м'яко видалений і збережений у резерві 1 годину.`)) return;
    try {
      const res = await fetch(`/api/repos/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      const data = await res.json();
      if (res.ok) {
        alert(data.message);
        setRepos(repos.filter(r => r.id !== id));
        if (selectedRepo?.id === id) setSelectedRepo(null);
      } else {
        alert(data.error || 'Помилка видалення');
      }
    } catch (err) {
      alert('Помилка видалення репозиторію');
    }
  };

  const handleDeleteRepoForever = async (id: string, name: string) => {
    if (!confirm(`УВАГА! Ви впевнені, що хочете НАЗАВЖДИ видалити репозиторій "${name}"?\nЦе ДІЯ НЕОБЕРНЕННА.`)) return;
    try {
      const res = await fetch(`/api/repos/${id}/forever`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      const data = await res.json();
      if (res.ok) {
        alert(data.message);
        setRepos(repos.filter(r => r.id !== id));
        if (selectedRepo?.id === id) setSelectedRepo(null);
      } else {
        alert(data.error || 'Помилка видалення');
      }
    } catch (err) {
      alert('Помилка видалення репозиторію');
    }
  };

  // Profile view render
  if (activeTab === 'profile') {
    return (
      <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '16px', padding: '2rem' }}>
        <h3 style={{ fontSize: '1.3rem', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: 0 }}>
          <UserCheck size={24} style={{ color: '#10b981' }} /> Налаштування доступу
        </h3>
        <div>
          <h4 style={{ fontSize: '1.1rem', marginBottom: '1.5rem', color: 'rgba(255,255,255,0.9)' }}>Ваші SSH-ключі</h4>
          
          {sshKeys.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '2rem' }}>
              {sshKeys.map(key => (
                <div key={key.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,0,0,0.2)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <div>
                    <div style={{ fontWeight: 600, color: '#fff', marginBottom: '0.2rem' }}>{key.title}</div>
                    <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.5)', fontFamily: 'monospace' }}>{key.fingerprint}</div>
                    <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)', marginTop: '0.2rem' }}>
                      Додано: {new Date(key.created_at).toLocaleDateString()}
                    </div>
                  </div>
                  <button 
                    onClick={() => handleDeleteSshKey(key.id)}
                    style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.4rem 0.8rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem' }}
                  >
                    Видалити
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.9rem', marginBottom: '2rem' }}>У вас ще немає доданих SSH-ключів.</div>
          )}

          <div style={{ background: 'rgba(255,255,255,0.02)', padding: '1.5rem', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)' }}>
            <h5 style={{ margin: '0 0 1rem 0', color: '#fff' }}>Додати новий SSH-ключ</h5>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <input 
                type="text" 
                value={newSshKeyTitle}
                onChange={(e) => setNewSshKeyTitle(e.target.value)}
                placeholder="Назва ключа (напр., Робочий ноутбук)" 
                style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.9rem' }}
              />
              <textarea 
                value={newSshKeyPayload}
                onChange={(e) => setNewSshKeyPayload(e.target.value)}
                placeholder="Вставте публічний SSH-ключ (починається з ssh-ed25519, ssh-rsa...)" 
                style={{ width: '100%', minHeight: '100px', padding: '0.7rem', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.9rem', fontFamily: 'monospace', resize: 'vertical' }}
              />
              <button 
                onClick={handleAddSshKey}
                disabled={savingSshKey || !newSshKeyTitle || !newSshKeyPayload}
                className="btn-primary" 
                style={{ alignSelf: 'flex-start', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.4rem', opacity: (!newSshKeyTitle || !newSshKeyPayload) ? 0.5 : 1 }}
              >
                {savingSshKey ? <Loader2 className="animate-spin" size={16} /> : 'Додати ключ'}
              </button>
            </div>
          </div>
        </div>
        <div style={{ marginTop: '2rem' }}>
          <h4 style={{ fontSize: '1.1rem', marginBottom: '1.5rem', color: 'rgba(255,255,255,0.9)' }}>Активні сесії</h4>
          {webSessions.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '2rem' }}>
              {webSessions.map(sess => (
                <div key={sess.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,0,0,0.2)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <div>
                    <div style={{ fontWeight: 600, color: '#fff', marginBottom: '0.2rem' }}>
                      Сесія {sess.id.substring(0, 8)} {sess.is_current ? <span style={{ color: '#10b981', fontSize: '0.8rem', marginLeft: '0.5rem' }}>(Поточна)</span> : ''}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)', marginTop: '0.2rem' }}>
                      Створено: {new Date(sess.created_at).toLocaleString()}<br/>
                      Остання активність: {new Date(sess.last_activity_at).toLocaleString()}
                    </div>
                  </div>
                  {!sess.is_current && (
                    <button 
                      onClick={() => handleRevokeSession(sess.id)}
                      style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.4rem 0.8rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem' }}
                    >
                      Завершити
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.9rem', marginBottom: '2rem' }}>Немає активних сесій.</div>
          )}
        </div>
      </div>
    );
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '2rem', margin: 0 }}>Вітаємо, {user?.username}!</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginTop: '0.4rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)' }}>
              ID: <code style={{ color: '#a78bfa', fontFamily: 'monospace' }}>{user?.user_id}</code>
            </span>
            <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)' }}>
              GPG FPR: <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{user?.gpg_fingerprint}</code>
            </span>
          </div>
        </div>
        {!selectedRepo && (
          <button 
            onClick={() => setShowCreateForm(true)} 
            className="btn-primary" 
            style={{ fontSize: '0.95rem', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
          >
            + Створити репозиторій
          </button>
        )}
      </div>

      {showCreateForm && (
        <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(139, 92, 246, 0.25)', borderRadius: '16px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <h3 style={{ fontSize: '1.3rem', margin: 0, color: '#a78bfa' }}>Створення нового репозиторію</h3>
          <form onSubmit={handleCreateRepo} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>Назва репозиторію:</label>
                <input type="text" value={newRepoName} onChange={(e) => setNewRepoName(e.target.value)} placeholder="my-cool-project" required style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>Рівень доступу:</label>
                <div style={{ display: 'flex', gap: '1rem', height: '100%', alignItems: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.95rem' }}>
                    <input type="radio" checked={newRepoPrivate} onChange={() => setNewRepoPrivate(true)} style={{ accentColor: '#8b5cf6' }} />
                    <Lock size={16} style={{ color: '#f59e0b' }} /> Приватний
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.95rem' }}>
                    <input type="radio" checked={!newRepoPrivate} onChange={() => setNewRepoPrivate(false)} style={{ accentColor: '#8b5cf6' }} />
                    <Globe size={16} style={{ color: '#10b981' }} /> Публічний
                  </label>
                </div>
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>Опис (Необов'язково):</label>
              <input type="text" value={newRepoDesc} onChange={(e) => setNewRepoDesc(e.target.value)} placeholder="Короткий опис проекту..." style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>URL для дзеркалювання (Необов'язково):</label>
              <input type="url" value={newRepoMirrorUrl} onChange={(e) => setNewRepoMirrorUrl(e.target.value)} placeholder="https://github.com/user/repo.git" style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }} />
            </div>
            {!newRepoMirrorUrl && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                  <input type="checkbox" checked={newRepoInitReadme} onChange={(e) => setNewRepoInitReadme(e.target.checked)} id="initReadmeCheckbox" style={{ accentColor: '#8b5cf6', width: '16px', height: '16px' }} />
                  <label htmlFor="initReadmeCheckbox" style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.8)', cursor: 'pointer' }}>Ініціалізувати репозиторій файлом README</label>
                </div>
                <div style={{ marginTop: '0.5rem' }}>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>Ліцензія (Необов'язково):</label>
                  <select value={newRepoLicense} onChange={(e) => setNewRepoLicense(e.target.value)} style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }}>
                    <option value="">Немає ліцензії (Власна)</option>
                    <option value="mit">MIT License</option>
                    <option value="apache-2.0">Apache License 2.0</option>
                    <option value="gpl-3.0">GNU General Public License v3.0</option>
                  </select>
                </div>
              </>
            )}
            {newRepoName && (
              <div style={{ background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '8px', padding: '1rem', fontSize: '0.85rem' }}>
                <span style={{ color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>Майбутня адреса клонування (SSH):</span>
                <code style={{ display: 'block', color: '#06b6d4', marginTop: '0.2rem', fontFamily: 'monospace' }}>
                  git clone ssh://git@127.0.0.1:2222/{user?.username}/{newRepoName}.git
                </code>
              </div>
            )}
            <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
              <button type="button" onClick={() => setShowCreateForm(false)} style={{ background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.15)', color: '#fff', padding: '0.6rem 1.2rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.95rem', fontWeight: 600 }}>Скасувати</button>
              <button type="submit" disabled={loading || !newRepoName} className="btn-primary" style={{ fontSize: '0.95rem', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                {loading ? <Loader2 className="animate-spin" size={16} /> : 'Створити репозиторій'}
              </button>
            </div>
          </form>
        </div>
      )}

      {!selectedRepo ? (
        <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '16px', padding: '2rem' }}>
          <h3 style={{ fontSize: '1.3rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: 0 }}>
            {`📂 Ваші репозиторії (${repos.length})`}
          </h3>
          {repos.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'rgba(255,255,255,0.4)' }}>
              <Globe size={40} style={{ marginBottom: '1rem', color: 'rgba(255,255,255,0.15)' }} />
              <p style={{ margin: 0 }}>У вас поки що немає репозиторіїв.</p>
              <p style={{ fontSize: '0.85rem', margin: '0.5rem 0 0 0' }}>Натисніть кнопку "+ Створити репозиторій", щоб створити свій перший проект.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {repos.map(repo => (
                <div key={repo.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', background: 'rgba(0,0,0,0.2)', padding: '1.2rem', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.2rem', color: '#60a5fa', fontWeight: 700 }}>
                      <span onClick={() => setSelectedRepo(repo)} style={{ cursor: 'pointer' }} onMouseOver={(e) => e.currentTarget.style.textDecoration = 'underline'} onMouseOut={(e) => e.currentTarget.style.textDecoration = 'none'}>
                        {repo.name}
                      </span>
                    </h4>
                    {repo.description && <p style={{ margin: '0.4rem 0 0 0', color: 'rgba(255,255,255,0.6)', fontSize: '0.9rem' }}>{repo.description}</p>}
                    <div style={{ marginTop: '0.8rem', display: 'flex', gap: '0.5rem' }}>
                      {repo.is_private ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}><Lock size={12} /> Приватний</span>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}><Globe size={12} /> Публічний</span>
                      )}
                      {repo.is_mirror && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(14, 165, 233, 0.1)', color: '#0ea5e9', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}>Дзеркало</span>
                      )}
                    </div>
                  </div>
                  <button onClick={() => handleDeleteRepo(repo.id, repo.name)} style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', color: '#ef4444', padding: '0.4rem 0.6rem', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.85rem' }}>
                    <Trash2 size={14} /> Видалити
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <RepositoryView 
          repo={selectedRepo} 
          sessionToken={sessionToken} 
          onBack={() => setSelectedRepo(null)} 
          onDelete={handleDeleteRepo} 
          onDeleteForever={handleDeleteRepoForever} 
        />
      )}
    </section>
  );
}
