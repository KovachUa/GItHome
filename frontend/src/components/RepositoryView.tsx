import { useState, useEffect } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Repository } from '../types';

interface RepositoryViewProps {
  repo: Repository;
  sessionToken: string;
  onBack: () => void;
  onDelete: (id: string, name: string) => void;
  onDeleteForever: (id: string, name: string) => void;
}

export function RepositoryView({ repo, sessionToken, onBack, onDelete, onDeleteForever }: RepositoryViewProps) {
  const [repoTree, setRepoTree] = useState<{mode: string, node_type: string, hash: string, name: string}[]>([]);
  const [loadingRepoDetails, setLoadingRepoDetails] = useState(false);
  const [repoTab, setRepoTab] = useState<'files' | 'commits' | 'pulls' | 'settings'>('files');
  const [currentPath, setCurrentPath] = useState('');
  const [repoCommits, setRepoCommits] = useState<{hash: string, author: string, date: string, message: string}[]>([]);
  const [pullRequests, setPullRequests] = useState<any[]>([]);
  const [isWatching, setIsWatching] = useState(false);


  const handleFetchTree = async (path: string) => {
    try {
      const url = path ? `/api/repos/${repo.id}/tree?path=${encodeURIComponent(path)}` : `/api/repos/${repo.id}/tree`;
      const treeRes = await fetch(url, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
      if (treeRes.ok) {
        setRepoTree(await treeRes.json());
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    const fetchRepoData = async () => {
      setLoadingRepoDetails(true);
      setRepoTree([]);
      setRepoTab('files');
      setCurrentPath('');
      setRepoCommits([]);
      try {
        await handleFetchTree('');
        const commitsRes = await fetch(`/api/repos/${repo.id}/commits`, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
        if (commitsRes.ok) {
          setRepoCommits(await commitsRes.json());
        }
        const pullsRes = await fetch(`/api/repos/${repo.id}/pulls`, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
        if (pullsRes.ok) {
          setPullRequests(await pullsRes.json());
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingRepoDetails(false);
      }
    };
    fetchRepoData();
  }, [repo.id, sessionToken]);

  const handleFolderClick = async (folderName: string) => {
    const newPath = currentPath ? `${currentPath}/${folderName}` : folderName;
    setCurrentPath(newPath);
    await handleFetchTree(newPath);
  };

  const handleNavigateUp = async () => {
    if (!currentPath) return;
    const parts = currentPath.split('/');
    parts.pop();
    const newPath = parts.join('/');
    setCurrentPath(newPath);
    await handleFetchTree(newPath);
  };

  const handleDeleteFile = async (fileName: string) => {
    const path = currentPath ? `${currentPath}/${fileName}` : fileName;
    const msg = prompt(`Ви впевнені, що хочете видалити ${path}?\nВведіть повідомлення комміту (необов'язково):`, `Видалено ${path}`);
    if (msg === null) return;

    try {
      const res = await fetch(`/api/repos/${repo.id}/file`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({ path, message: msg })
      });
      if (res.ok) {
        alert('Файл видалено!');
        await handleFetchTree(currentPath);
      } else {
        const data = await res.json();
        alert(data.error || 'Помилка видалення');
      }
    } catch (e) {
      alert('Помилка з\'єднання');
    }
  };





  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button 
            onClick={onBack}
            style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer' }}
          >
            ← Назад до списку
          </button>
          <h2 style={{ margin: 0, fontSize: '1.5rem', color: '#fff' }}>
            {repo.name}
          </h2>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '0.4rem 0.8rem', borderRadius: '6px', color: '#fff', cursor: 'pointer' }} onClick={async () => {
            try {
              const res = await fetch(`/api/repos/${repo.id}/watch`, { method: isWatching ? 'DELETE' : 'POST', headers: { 'Authorization': `Bearer ${sessionToken}` }});
              if(res.ok) setIsWatching(!isWatching);
            } catch (e) {}
          }}>
            {isWatching ? 'Unwatch' : 'Watch'}
          </button>
          <button style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '0.4rem 0.8rem', borderRadius: '6px', color: '#fff', cursor: 'pointer' }} onClick={async () => {
            try {
              const res = await fetch(`/api/repos/${repo.id}/fork`, { method: 'POST', headers: { 'Authorization': `Bearer ${sessionToken}` }});
              if(res.ok) { alert('Форк успішно створено!'); onBack(); }
            } catch (e) {}
          }}>
            Fork
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(0,0,0,0.15)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.03)' }}>
        <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.85rem' }}>
          <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>SSH:</span>
          <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{repo.clone_url_ssh}</code>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.85rem' }}>
          <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>HTTP:</span>
          <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{repo.clone_url_http}</code>
        </div>
      </div>

      {loadingRepoDetails ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: 'rgba(255,255,255,0.5)' }}><Loader2 className="animate-spin" style={{ margin: '0 auto' }} /> Завантаження...</div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '1rem', borderBottom: '1px solid rgba(255,255,255,0.1)', marginBottom: '1rem', overflowX: 'auto' }}>
            <button 
              onClick={() => setRepoTab('files')}
              style={{ background: 'transparent', border: 'none', color: repoTab === 'files' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: repoTab === 'files' ? 600 : 400, borderBottom: repoTab === 'files' ? '2px solid #8b5cf6' : '2px solid transparent', paddingBottom: '0.5rem', fontSize: '1rem', whiteSpace: 'nowrap' }}
            >
              Файли
            </button>
            <button 
              onClick={() => setRepoTab('commits')}
              style={{ background: 'transparent', border: 'none', color: repoTab === 'commits' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: repoTab === 'commits' ? 600 : 400, borderBottom: repoTab === 'commits' ? '2px solid #10b981' : '2px solid transparent', paddingBottom: '0.5rem', fontSize: '1rem', whiteSpace: 'nowrap' }}
            >
              Комміти
            </button>
            <button 
              onClick={() => setRepoTab('pulls')}
              style={{ background: 'transparent', border: 'none', color: repoTab === 'pulls' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: repoTab === 'pulls' ? 600 : 400, borderBottom: repoTab === 'pulls' ? '2px solid #f59e0b' : '2px solid transparent', paddingBottom: '0.5rem', fontSize: '1rem', whiteSpace: 'nowrap' }}
            >
              Pull Requests
            </button>
            <button 
              onClick={() => setRepoTab('settings')}
              style={{ background: 'transparent', border: 'none', color: repoTab === 'settings' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: repoTab === 'settings' ? 600 : 400, borderBottom: repoTab === 'settings' ? '2px solid #64748b' : '2px solid transparent', paddingBottom: '0.5rem', fontSize: '1rem', whiteSpace: 'nowrap' }}
            >
              Налаштування
            </button>
          </div>

          {repoTab === 'files' && (
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', overflow: 'hidden' }}>
              <div style={{ padding: '0.8rem 1rem', background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(255,255,255,0.08)', fontWeight: 600, fontSize: '0.9rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <span>📁 /{currentPath}</span>
              </div>
              {repoTree.length === 0 && !currentPath ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'rgba(255,255,255,0.4)', fontSize: '0.9rem' }}>Репозиторій порожній</div>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {currentPath && (
                    <li style={{ display: 'flex', gap: '1rem', padding: '0.6rem 1rem', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: '0.9rem' }}>
                      <span onClick={handleNavigateUp} style={{ color: '#60a5fa', cursor: 'pointer', fontWeight: 600 }}>.. (нагору)</span>
                    </li>
                  )}
                  {repoTree.map((file, i) => (
                    <li key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 1rem', borderBottom: i < repoTree.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none', fontSize: '0.9rem' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        {file.node_type === 'blob' ? (
                          <span 
                            style={{ color: '#9ca3af', cursor: 'pointer', textDecoration: 'none' }}
                            onMouseOver={(e) => e.currentTarget.style.textDecoration = 'underline'}
                            onMouseOut={(e) => e.currentTarget.style.textDecoration = 'none'}
                          >
                            📄 {file.name}
                          </span>
                        ) : (
                          <span 
                            onClick={() => handleFolderClick(file.name)}
                            style={{ color: '#60a5fa', cursor: 'pointer', fontWeight: 600 }}
                            onMouseOver={(e) => e.currentTarget.style.textDecoration = 'underline'}
                            onMouseOut={(e) => e.currentTarget.style.textDecoration = 'none'}
                          >
                            📁 {file.name}
                          </span>
                        )}
                      </div>
                      {file.node_type === 'blob' && (
                        <button 
                          onClick={() => handleDeleteFile(file.name)}
                          title="Видалити файл"
                          style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '0.2rem', display: 'flex', alignItems: 'center', opacity: 0.7 }}
                          onMouseOver={(e) => e.currentTarget.style.opacity = '1'}
                          onMouseOut={(e) => e.currentTarget.style.opacity = '0.7'}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {repoTab === 'commits' && (
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', overflow: 'hidden' }}>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {repoCommits.length === 0 ? (
                  <div style={{ padding: '2rem', textAlign: 'center', color: 'rgba(255,255,255,0.4)', fontSize: '0.9rem' }}>Історія коммітів порожня</div>
                ) : (
                  repoCommits.map((commit, i) => (
                    <li key={i} style={{ padding: '1rem', borderBottom: i < repoCommits.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.3rem' }}>
                        <strong style={{ color: '#e5e7eb' }}>{commit.message}</strong>
                        <code style={{ color: '#06b6d4', fontSize: '0.8rem' }}>{commit.hash.substring(0, 7)}</code>
                      </div>
                      <div style={{ display: 'flex', gap: '1rem', fontSize: '0.8rem', color: 'rgba(255,255,255,0.5)' }}>
                        <span>👤 {commit.author}</span>
                        <span>🕒 {commit.date}</span>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}

          {repoTab === 'pulls' && (
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', overflow: 'hidden', padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
                <h3 style={{ margin: 0, color: '#fff' }}>Pull Requests</h3>
                <button className="btn-primary" onClick={() => setRepoTab('settings')} style={{ padding: '0.4rem 0.8rem', fontSize: '0.9rem' }}>+ Новий PR</button>
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {pullRequests.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.4)', padding: '2rem' }}>Немає відкритих Pull Requests</div>
                ) : (
                  pullRequests.map((pr, i) => (
                    <li key={i} style={{ padding: '1rem', borderBottom: i < pullRequests.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <strong style={{ color: '#e5e7eb', fontSize: '1.1rem', display: 'block', marginBottom: '0.3rem' }}>{pr.title}</strong>
                        <div style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)', display: 'flex', gap: '0.8rem' }}>
                          <span>#{pr.id.substring(0, 8)}</span>
                          <span>{pr.base_branch} ← {pr.head_branch}</span>
                          <span style={{ color: pr.status === 'open' ? '#10b981' : '#8b5cf6' }}>{pr.status.toUpperCase()}</span>
                        </div>
                      </div>
                      <button className="btn-primary" onClick={async () => {
                        try {
                          const res = await fetch(`/api/repos/${repo.id}/pulls/${pr.id}/merge`, { method: 'POST', headers: { 'Authorization': `Bearer ${sessionToken}` }});
                          if(res.ok) { alert('PR Merged!'); setRepoTab('commits'); } else { alert('Merge failed'); }
                        } catch (e) {}
                      }} style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem', background: '#10b981' }}>
                        Merge
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}

          {repoTab === 'settings' && (
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '1.5rem' }}>
               {/* Danger Zone */}
               <div style={{ marginTop: '2rem', borderTop: '1px solid rgba(239, 68, 68, 0.2)', paddingTop: '2rem' }}>
                <h4 style={{ color: '#ef4444', margin: '0 0 1rem 0' }}>Danger Zone</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(239, 68, 68, 0.05)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.1)' }}>
                    <div>
                      <strong style={{ color: '#e5e7eb', display: 'block', marginBottom: '0.3rem' }}>М'яке видалення (Soft Delete)</strong>
                      <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)' }}>Репозиторій буде приховано, але його можна відновити протягом 1 години.</span>
                    </div>
                    <button onClick={() => onDelete(repo.id, repo.name)} style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.5rem 1rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}>Видалити</button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(239, 68, 68, 0.1)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                    <div>
                      <strong style={{ color: '#ef4444', display: 'block', marginBottom: '0.3rem' }}>Остаточне видалення (Hard Delete)</strong>
                      <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)' }}>Миттєве знищення всіх даних з диска. Дія незворотня.</span>
                    </div>
                    <button onClick={() => onDeleteForever(repo.id, repo.name)} style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}>Видалити назавжди</button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
