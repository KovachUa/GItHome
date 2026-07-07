import { useState, useEffect } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { 
  Shield, 
  Key, 
  Bot, 
  Trash2, 
  Clipboard, 
  Terminal, 
  ArrowRight, 
  UserCheck, 
  AlertTriangle, 
  ShieldCheck,
  Check,
  Loader2,
  Lock,
  Globe
} from 'lucide-react';

interface User {
  user_id: string;
  username: string;
  gpg_fingerprint: string;
  is_admin: boolean;
  email?: string;
  bio?: string;
}


interface Repository {
  id: string;
  name: string;
  description: string | null;
  is_private: boolean;
  is_mirror: boolean;
  clone_url_ssh: string;
  clone_url_http: string;
  created_at: string;
}

function App() {
  const [view, setView] = useState<'landing' | 'auth' | 'dashboard'>('landing');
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

  // App Global State
  const [user, setUser] = useState<User | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(
    localStorage.getItem('githome_session')
  );
  const [repos, setRepos] = useState<Repository[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchingUser, setFetchingUser] = useState(true);


  // Repository View State
  const [error, setError] = useState<string | null>(null);
  const [copiedChallenge, setCopiedChallenge] = useState(false);
  const [copiedCloneUrl, setCopiedCloneUrl] = useState<string | null>(null);
  
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null);
  const [repoTree, setRepoTree] = useState<{mode: string, node_type: string, hash: string, name: string}[]>([]);
  const [repoReadme, setRepoReadme] = useState<string | null>(null);
  const [loadingRepoDetails, setLoadingRepoDetails] = useState(false);
  const [repoTab, setRepoTab] = useState<'files' | 'commits' | 'pulls' | 'settings'>('files');
  const [currentPath, setCurrentPath] = useState('');
  const [repoCommits, setRepoCommits] = useState<{hash: string, author: string, date: string, message: string}[]>([]);
  
  // Gitea Features State
  const [branches, setBranches] = useState<string[]>([]);
  const [pullRequests, setPullRequests] = useState<any[]>([]);
  const [isWatching, setIsWatching] = useState(false);
  const [prBaseBranch, setPrBaseBranch] = useState('main');
  const [prHeadBranch, setPrHeadBranch] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [prDesc, _setPrDesc] = useState('');

  // File Editor State
  const [editingFile, setEditingFile] = useState<{ path: string, content: string } | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [savingFile, setSavingFile] = useState(false);

  // Dashboard Tabs State
  const [activeTab, setActiveTab] = useState<'all' | 'public' | 'private' | 'mirror' | 'profile'>('all');

  // Profile Edit State (Cleaned up, only SSH keys left)

  // SSH Keys State
  const [sshKeys, setSshKeys] = useState<any[]>([]);
  const [newSshKeyTitle, setNewSshKeyTitle] = useState('');
  const [newSshKeyPayload, setNewSshKeyPayload] = useState('');
  const [savingSshKey, setSavingSshKey] = useState(false);

  // Web Sessions State
  const [webSessions, setWebSessions] = useState<any[]>([]);

  // Repository Creation State
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [newRepoMirrorUrl, setNewRepoMirrorUrl] = useState('');
  const [newRepoInitReadme, setNewRepoInitReadme] = useState(false);
  const [newRepoLicense, setNewRepoLicense] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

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
          // Token expired or invalid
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

  // Fetch repositories
  const fetchRepos = async (token: string) => {
    try {
      const res = await fetch('/api/repos', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setRepos(data);
      }
    } catch (err) {
      console.error('Failed to fetch repositories:', err);
    }
  };

  // Fetch repos when user logs in or transitions to dashboard
  useEffect(() => {
    if (view === 'dashboard' && sessionToken) {
      fetchRepos(sessionToken);
    }
  }, [view, sessionToken]);

  // Handle Copy Command Helper
  const handleCopyChallengeCommand = () => {
    if (!challengeText) return;
    const command = `echo "${challengeText}" | gpg --local-user ${loginFingerprint || loginUsername} --clear-sign`;
    navigator.clipboard.writeText(command);
    setCopiedChallenge(true);
    setTimeout(() => setCopiedChallenge(false), 2000);
  };

  const handleCopyCloneUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedCloneUrl(url);
    setTimeout(() => setCopiedCloneUrl(null), 2000);
  };

  // Register Handler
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

  // Get Challenge Handler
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

  // Login Handler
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
        localStorage.setItem('githome_session', data.session_token);
        setSessionToken(data.session_token);
        if (data.user) {
          setUser(data.user);
        }
        setView('dashboard');
        
        // Reset login states
        setChallengeId(null);
        setChallengeText(null);
        setSignature('');
        setLoginUsername('');
      } else {
        setError(data.error || 'Вхід не вдався');
      }
    } catch (err) {
      setError('Помилка автентифікації');
    } finally {
      setLoading(false);
    }
  };

  // Logout Handler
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
      setRepos([]);
      setView('landing');
    }
  };

  // Create Repository Handler
  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName || !sessionToken) return;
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
          description: newRepoDesc ? newRepoDesc : null,
          is_private: newRepoPrivate,
          mirror_url: newRepoMirrorUrl ? newRepoMirrorUrl : null,
          init_readme: newRepoInitReadme,
          license: newRepoLicense ? newRepoLicense : null
        })
      });

      const data = await res.json();

      if (res.ok) {
        setRepos([data, ...repos]);
        setNewRepoName('');
        setNewRepoDesc('');
        setNewRepoPrivate(true);
        setNewRepoMirrorUrl('');
        setNewRepoInitReadme(false);
        setNewRepoLicense('');
        setShowCreateForm(false);
      } else {
        alert(data.error || 'Не вдалося створити репозиторій');
      }
    } catch (err) {
      alert('Помилка з\'єднання з сервером');
    } finally {
      setLoading(false);
    }
  };



  const fetchSshKeys = async () => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/ssh-keys', {
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) {
        setSshKeys(await res.json());
      }
    } catch (e) {
      console.error(e);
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
      if (res.ok) {
        fetchSshKeys();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchWebSessions = async () => {
    if (!sessionToken) return;
    try {
      const res = await fetch('/api/auth/sessions', {
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });
      if (res.ok) {
        setWebSessions(await res.json());
      }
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
      if (res.ok) {
        fetchWebSessions();
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (activeTab === 'profile') {
      fetchSshKeys();
      fetchWebSessions();
    }
  }, [activeTab, sessionToken]);

  const handleDeleteRepo = async (id: string, name: string) => {
    if (!confirm(`Ви впевнені, що хочете видалити репозиторій "${name}"?\nКод буде м'яко видалений і збережений у резерві 1 годину.`)) {
      return;
    }
    if (!sessionToken) return;

    try {
      const res = await fetch(`/api/repos/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${sessionToken}`
        }
      });
      const data = await res.json();

      if (res.ok) {
        alert(data.message);
        setRepos(repos.filter(r => r.id !== id));
        if (selectedRepo?.id === id) setView('dashboard');
      } else {
        alert(data.error || 'Помилка видалення');
      }
    } catch (err) {
      alert('Помилка видалення репозиторію');
    }
  };

  const handleDeleteRepoForever = async (id: string, name: string) => {
    if (!confirm(`УВАГА! Ви впевнені, що хочете НАЗАВЖДИ видалити репозиторій "${name}"?\nЦе ДІЯ НЕОБЕРНЕННА. Всі файли, коміти та налаштування будуть знищені миттєво.`)) {
      return;
    }
    if (!sessionToken) return;

    try {
      const res = await fetch(`/api/repos/${id}/forever`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${sessionToken}`
        }
      });
      const data = await res.json();

      if (res.ok) {
        alert(data.message);
        setRepos(repos.filter(r => r.id !== id));
        if (selectedRepo?.id === id) setView('dashboard');
      } else {
        alert(data.error || 'Помилка видалення');
      }
    } catch (err) {
      alert('Помилка видалення репозиторію');
    }
  };

  const handleFetchTree = async (repoId: string, path: string) => {
    try {
      const url = path ? `/api/repos/${repoId}/tree?path=${encodeURIComponent(path)}` : `/api/repos/${repoId}/tree`;
      const treeRes = await fetch(url, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
      if (treeRes.ok) {
        setRepoTree(await treeRes.json());
      }
    } catch (e) {
      console.error(e);
    }
  };



  const handleSelectRepo = async (repo: Repository | (Repository & { owner_username: string })) => {
    setSelectedRepo(repo);
    setLoadingRepoDetails(true);
    setRepoTree([]);
    setRepoReadme(null);
    setEditingFile(null);
    setRepoTab('files');
    setCurrentPath('');
    setRepoCommits([]);
    try {
      await handleFetchTree(repo.id, '');
      const readmeRes = await fetch(`/api/repos/${repo.id}/readme`, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
      if (readmeRes.ok) {
        const data = await readmeRes.json();
        setRepoReadme(data.content);
      }
      const commitsRes = await fetch(`/api/repos/${repo.id}/commits`, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
      if (commitsRes.ok) {
        setRepoCommits(await commitsRes.json());
      }
      // Gitea Features fetch
      const branchesRes = await fetch(`/api/repos/${repo.id}/branches`, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
      if (branchesRes.ok) {
        setBranches(await branchesRes.json());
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

  const handleFolderClick = async (folderName: string) => {
    if (!selectedRepo) return;
    const newPath = currentPath ? `${currentPath}/${folderName}` : folderName;
    setCurrentPath(newPath);
    await handleFetchTree(selectedRepo.id, newPath);
  };

  const handleNavigateUp = async () => {
    if (!selectedRepo || !currentPath) return;
    const parts = currentPath.split('/');
    parts.pop();
    const newPath = parts.join('/');
    setCurrentPath(newPath);
    await handleFetchTree(selectedRepo.id, newPath);
  };

  const handleDeleteFile = async (fileName: string) => {
    if (!selectedRepo) return;
    const path = currentPath ? `${currentPath}/${fileName}` : fileName;
    const msg = prompt(`Ви впевнені, що хочете видалити ${path}?\nВведіть повідомлення комміту (необов'язково):`, `Видалено ${path}`);
    if (msg === null) return;

    try {
      const res = await fetch(`/api/repos/${selectedRepo.id}/file`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({ path, message: msg })
      });
      if (res.ok) {
        alert('Файл видалено!');
        await handleFetchTree(selectedRepo.id, currentPath);
      } else {
        const data = await res.json();
        alert(data.error || 'Помилка видалення');
      }
    } catch (e) {
      alert('Помилка з\'єднання');
    }
  };

  const handleFileClick = async (path: string) => {
    if (!selectedRepo) return;
    try {
      const res = await fetch(`/api/repos/${selectedRepo.id}/file?path=${encodeURIComponent(path)}`, { headers: { 'Authorization': `Bearer ${sessionToken}` } });
      if (res.ok) {
        const data = await res.json();
        setEditingFile({ path, content: data.content });
        setCommitMessage(`Оновлено ${path}`);
      }
    } catch (e) {
      console.error("Помилка завантаження файлу", e);
    }
  };

  const handleSaveFile = async () => {
    if (!selectedRepo || !editingFile) return;
    setSavingFile(true);
    try {
      const res = await fetch(`/api/repos/${selectedRepo.id}/file`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionToken}`
        },
        body: JSON.stringify({
          path: currentPath ? `${currentPath}/${editingFile.path}` : editingFile.path,
          content: editingFile.content,
          message: commitMessage || `Оновлено ${editingFile.path}`
        })
      });
      if (res.ok) {
        alert('Файл успішно збережено!');
        setEditingFile(null);
        // Refresh repo details
        await handleFetchTree(selectedRepo.id, currentPath);
      } else {
        const data = await res.json();
        alert(data.error || 'Помилка збереження файлу');
      }
    } catch (e) {
      console.error(e);
      alert('Помилка з\'єднання');
    } finally {
      setSavingFile(false);
    }
  };

  // Helper formatting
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
        <div onClick={() => setView('landing')} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
          <Shield style={{ color: '#8b5cf6' }} size={28} />
          <span style={{ fontSize: '1.4rem', fontWeight: 700, letterSpacing: '-0.03em', background: 'linear-gradient(to right, #ffffff, #a78bfa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            GItHome
          </span>
        </div>
        <div>
          {view === 'dashboard' && user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#10b981', fontSize: '0.9rem', fontWeight: 600, cursor: 'pointer' }} onClick={() => { setView('dashboard'); setActiveTab('profile'); setSelectedRepo(null); setShowCreateForm(false); }}>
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
                onClick={() => { setAuthMode('login'); setView('auth'); setError(null); }} 
                style={{ background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.15)', color: '#fff', padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.9rem' }}
              >
                Увійти
              </button>
              <button 
                onClick={() => { setAuthMode('register'); setView('auth'); setError(null); }} 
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
        
        {/* LANDING VIEW */}
        {view === 'landing' && (
          <>
            {/* Hero Section */}
            <section style={{ textAlign: 'center', margin: '4rem 0' }}>
              <h1 style={{ fontSize: '3.2rem', fontWeight: 800, marginBottom: '1.5rem', lineHeight: 1.1 }}>
                Повноцінна Git-платформа <br />
                <span style={{ background: 'linear-gradient(to right, #8b5cf6, #06b6d4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                  на базі GPG без паролів
                </span>
              </h1>
              <p style={{ fontSize: '1.2rem', color: 'rgba(255, 255, 255, 0.6)', maxWidth: '700px', margin: '0 auto 2.5rem' }}>
                Сучасний Gitea/GitHub-подібний інтерфейс із максимальним фокусом на локальну безпеку, пентест-перевіркою та повним контролем над вашим кодом.
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem' }}>
                <button onClick={() => { setAuthMode('register'); setView('auth'); setError(null); }} className="btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.1rem', padding: '0.8rem 1.6rem' }}>
                  Зареєструватися <ArrowRight size={20} />
                </button>
                <button onClick={() => { setAuthMode('login'); setView('auth'); setError(null); }} style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.1)', color: '#fff', padding: '0.8rem 1.6rem', borderRadius: '8px', cursor: 'pointer', fontSize: '1.1rem', fontWeight: 600 }}>
                  Увійти
                </button>
              </div>
            </section>

            {/* Features Grid */}
            <section style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
              gap: '1.5rem',
              margin: '3rem 0'
            }}>
              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '2rem' }}>
                <Shield style={{ color: '#8b5cf6', marginBottom: '1rem' }} size={32} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Вхід без паролів</h3>
                <p style={{ color: 'rgba(255, 255, 255, 0.5)', margin: 0, fontSize: '0.95rem' }}>
                  Автентифікація через криптографічний Challenge-Response підпис за допомогою вашого локального GPG-ключа. Нічого не зберігається на сервері.
                </p>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '2rem' }}>
                <Terminal style={{ color: '#06b6d4', marginBottom: '1rem' }} size={32} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Повноцінний Web UI</h3>
                <p style={{ color: 'rgba(255, 255, 255, 0.5)', margin: 0, fontSize: '0.95rem' }}>
                  Переглядайте код, файлову структуру, коміти. Створюйте гілки, форки та Pull Requests прямо з браузера, як у Gitea.
                </p>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '2rem' }}>
                <Key style={{ color: '#10b981', marginBottom: '1rem' }} size={32} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Безпечний Git SSH</h3>
                <p style={{ color: 'rgba(255, 255, 255, 0.5)', margin: 0, fontSize: '0.95rem' }}>
                  Легко керуйте своїми SSH ключами через інтерфейс. Виконуйте `git clone` та `push` напряму через SSH без введення паролів.
                </p>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '2rem' }}>
                <Lock style={{ color: '#f59e0b', marginBottom: '1rem' }} size={32} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Управління доступом</h3>
                <p style={{ color: 'rgba(255, 255, 255, 0.5)', margin: 0, fontSize: '0.95rem' }}>
                  Переглядайте всі свої активні веб-сесії та миттєво відкликайте доступ з інших пристроїв одним кліком.
                </p>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '2rem' }}>
                <Trash2 style={{ color: '#ef4444', marginBottom: '1rem' }} size={32} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Контроль видалення</h3>
                <p style={{ color: 'rgba(255, 255, 255, 0.5)', margin: 0, fontSize: '0.95rem' }}>
                  М'яке видалення репозиторіїв з резервом на 1 годину, або екстрене фізичне знищення (Danger Zone) без можливості відновлення.
                </p>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '2rem' }}>
                <Shield style={{ color: '#f43f5e', marginBottom: '1rem' }} size={32} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Протестовано на безпеку</h3>
                <p style={{ color: 'rgba(255, 255, 255, 0.5)', margin: 0, fontSize: '0.95rem' }}>
                  Пентест-перевірка від AI виключає SQL Injection, XSS, IDOR та Path Traversal. Надійність Rust-бекенду гарантує вашу безпеку.
                </p>
              </div>
            </section>
          </>
        )}

        {/* AUTHENTICATION VIEW */}
        {view === 'auth' && (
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



                <button type="submit" disabled={loading} className="btn-primary" style={{ width: '100%', padding: '0.8rem', fontSize: '1.1rem', marginTop: '0.5rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}>
                  {loading ? <Loader2 className="animate-spin" size={20} /> : 'Зареєструватися'}
                </button>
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
                    <button 
                      type="button" 
                      onClick={handleGetChallenge} 
                      disabled={loading || !loginUsername}
                      className="btn-primary" 
                      style={{ width: '100%', padding: '0.8rem', fontSize: '1.1rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}
                    >
                      {loading ? <Loader2 className="animate-spin" size={20} /> : 'Отримати криптографічний челендж'}
                    </button>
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
                        {loading ? <Loader2 className="animate-spin" size={20} /> : 'Підтвердити підпис та увійти'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </section>
        )}

        {/* DASHBOARD VIEW */}
        {(view === 'dashboard' && user) && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            {/* Dashboard Welcome Header */}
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
              <button 
                onClick={() => setShowCreateForm(true)} 
                className="btn-primary" 
                style={{ fontSize: '0.95rem', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              >
                + Створити репозиторій
              </button>
            </div>

            {/* CREATE REPO DIALOG (IF ACTIVE) */}
            {showCreateForm && (
              <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(139, 92, 246, 0.25)', borderRadius: '16px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <h3 style={{ fontSize: '1.3rem', margin: 0, color: '#a78bfa' }}>Створення нового репозиторію</h3>
                <form onSubmit={handleCreateRepo} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>
                        Назва репозиторію:
                      </label>
                      <input 
                        type="text" 
                        value={newRepoName}
                        onChange={(e) => setNewRepoName(e.target.value)}
                        placeholder="my-cool-project" 
                        required
                        style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>
                        Рівень доступу:
                      </label>
                      <div style={{ display: 'flex', gap: '1rem', height: '100%', alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.95rem' }}>
                          <input 
                            type="radio" 
                            checked={newRepoPrivate} 
                            onChange={() => setNewRepoPrivate(true)} 
                            style={{ accentColor: '#8b5cf6' }}
                          />
                          <Lock size={16} style={{ color: '#f59e0b' }} /> Приватний
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.95rem' }}>
                          <input 
                            type="radio" 
                            checked={!newRepoPrivate} 
                            onChange={() => setNewRepoPrivate(false)} 
                            style={{ accentColor: '#8b5cf6' }}
                          />
                          <Globe size={16} style={{ color: '#10b981' }} /> Публічний
                        </label>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>
                      Опис (Необов'язково):
                    </label>
                    <input 
                      type="text" 
                      value={newRepoDesc}
                      onChange={(e) => setNewRepoDesc(e.target.value)}
                      placeholder="Короткий опис проекту..." 
                      style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>
                      URL для дзеркалювання (Необов'язково):
                    </label>
                    <input 
                      type="url" 
                      value={newRepoMirrorUrl}
                      onChange={(e) => setNewRepoMirrorUrl(e.target.value)}
                      placeholder="https://github.com/user/repo.git" 
                      style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }}
                    />
                  </div>

                  {!newRepoMirrorUrl && (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                        <input 
                          type="checkbox" 
                          checked={newRepoInitReadme}
                          onChange={(e) => setNewRepoInitReadme(e.target.checked)}
                          id="initReadmeCheckbox"
                          style={{ accentColor: '#8b5cf6', width: '16px', height: '16px' }}
                        />
                        <label htmlFor="initReadmeCheckbox" style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.8)', cursor: 'pointer' }}>
                          Ініціалізувати репозиторій файлом README
                        </label>
                      </div>

                      <div style={{ marginTop: '0.5rem' }}>
                        <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '0.4rem' }}>
                          Ліцензія (Необов'язково):
                        </label>
                        <select
                          value={newRepoLicense}
                          onChange={(e) => setNewRepoLicense(e.target.value)}
                          style={{ width: '100%', padding: '0.7rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#fff', fontSize: '0.95rem', boxSizing: 'border-box' }}
                        >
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
                    <button 
                      type="button" 
                      onClick={() => { setShowCreateForm(false); setNewRepoName(''); setNewRepoDesc(''); setNewRepoMirrorUrl(''); setNewRepoInitReadme(false); setNewRepoLicense(''); }}
                      style={{ background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.15)', color: '#fff', padding: '0.6rem 1.2rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.95rem', fontWeight: 600 }}
                    >
                      Скасувати
                    </button>
                    <button 
                      type="submit" 
                      disabled={loading || !newRepoName}
                      className="btn-primary" 
                      style={{ fontSize: '0.95rem', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                    >
                      {loading ? <Loader2 className="animate-spin" size={16} /> : 'Створити репозиторій'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* PROFILE EDIT TAB */}
            {activeTab === 'profile' && !showCreateForm && (
              <div style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '16px', padding: '2rem' }}>
                <h3 style={{ fontSize: '1.3rem', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: 0 }}>
                  <UserCheck size={24} style={{ color: '#10b981' }} /> Налаштування доступу
                </h3>

                {/* SSH Keys Management Section */}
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

                {/* Web Sessions Management Section */}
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
            )}

            {activeTab !== 'profile' && !showCreateForm && (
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
              ) : selectedRepo ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <button 
                        onClick={() => setSelectedRepo(null)}
                        style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer' }}
                      >
                        ← Назад до списку
                      </button>
                      <h2 style={{ margin: 0, fontSize: '1.5rem', color: '#fff' }}>
                        {selectedRepo.name}
                      </h2>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '0.4rem 0.8rem', borderRadius: '6px', color: '#fff', cursor: 'pointer' }} onClick={async () => {
                        try {
                          const res = await fetch(`/api/repos/${selectedRepo.id}/watch`, { method: isWatching ? 'DELETE' : 'POST', headers: { 'Authorization': `Bearer ${sessionToken}` }});
                          if(res.ok) setIsWatching(!isWatching);
                        } catch (e) {}
                      }}>
                        {isWatching ? 'Unwatch' : 'Watch'}
                      </button>
                      <button style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', padding: '0.4rem 0.8rem', borderRadius: '6px', color: '#fff', cursor: 'pointer' }} onClick={async () => {
                        try {
                          const res = await fetch(`/api/repos/${selectedRepo.id}/fork`, { method: 'POST', headers: { 'Authorization': `Bearer ${sessionToken}` }});
                          if(res.ok) { alert('Форк успішно створено!'); fetchRepos(sessionToken!); }
                        } catch (e) {}
                      }}>
                        Fork
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(0,0,0,0.15)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.03)' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.85rem' }}>
                      <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>SSH:</span>
                      <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{selectedRepo.clone_url_ssh}</code>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.85rem' }}>
                      <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>HTTP:</span>
                      <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{selectedRepo.clone_url_http}</code>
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
                                        onClick={() => handleFileClick(file.name)}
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
                                      const res = await fetch(`/api/repos/${selectedRepo.id}/pulls/${pr.id}/merge`, { method: 'POST', headers: { 'Authorization': `Bearer ${sessionToken}` }});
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
                          <h3 style={{ margin: '0 0 1rem 0', color: '#fff' }}>Створити Pull Request</h3>
                          <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
                            <div style={{ flex: 1 }}>
                              <label style={{ display: 'block', marginBottom: '0.4rem', color: 'rgba(255,255,255,0.6)', fontSize: '0.9rem' }}>Base branch</label>
                              <select value={prBaseBranch} onChange={(e) => setPrBaseBranch(e.target.value)} style={{ width: '100%', padding: '0.6rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '4px', color: '#fff' }}>
                                {branches.map(b => <option key={b} value={b}>{b}</option>)}
                              </select>
                            </div>
                            <div style={{ flex: 1 }}>
                              <label style={{ display: 'block', marginBottom: '0.4rem', color: 'rgba(255,255,255,0.6)', fontSize: '0.9rem' }}>Compare (Head branch)</label>
                              <select value={prHeadBranch} onChange={(e) => setPrHeadBranch(e.target.value)} style={{ width: '100%', padding: '0.6rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '4px', color: '#fff' }}>
                                <option value="">Виберіть гілку...</option>
                                {branches.map(b => <option key={b} value={b}>{b}</option>)}
                              </select>
                            </div>
                          </div>
                          <div style={{ marginBottom: '1rem' }}>
                            <input type="text" placeholder="Назва PR" value={prTitle} onChange={e => setPrTitle(e.target.value)} style={{ width: '100%', padding: '0.6rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '4px', color: '#fff', boxSizing: 'border-box' }} />
                          </div>
                          <button className="btn-primary" onClick={async () => {
                            if(!prHeadBranch || !prTitle) return alert('Заповніть усі поля');
                            try {
                              const res = await fetch(`/api/repos/${selectedRepo.id}/pulls`, {
                                method: 'POST',
                                headers: { 'Authorization': `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
                                body: JSON.stringify({ base_branch: prBaseBranch, head_branch: prHeadBranch, title: prTitle, description: prDesc })
                              });
                              if(res.ok) { alert('PR створено!'); setRepoTab('pulls'); }
                            } catch (e) {}
                          }}>Створити Pull Request</button>

                          {/* Danger Zone */}
                          <div style={{ marginTop: '3rem', paddingTop: '2rem', borderTop: '1px solid rgba(239, 68, 68, 0.3)' }}>
                            <h3 style={{ margin: '0 0 1rem 0', color: '#ef4444' }}>Danger Zone (Небезпечна зона)</h3>
                            
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(239, 68, 68, 0.05)', padding: '1.5rem', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.2)', marginBottom: '1rem' }}>
                              <div>
                                <strong style={{ display: 'block', color: '#fff', marginBottom: '0.4rem', fontSize: '1.05rem' }}>М'яке видалення (Soft Delete)</strong>
                                <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.9rem' }}>Репозиторій буде сховано. У вас буде 1 година на його відновлення перед фізичним видаленням.</span>
                              </div>
                              <button onClick={() => handleDeleteRepo(selectedRepo.id, selectedRepo.name)} style={{ background: 'transparent', color: '#ef4444', border: '1px solid #ef4444', padding: '0.6rem 1.2rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                Видалити (1 година)
                              </button>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(239, 68, 68, 0.1)', padding: '1.5rem', borderRadius: '8px', border: '1px solid #ef4444' }}>
                              <div>
                                <strong style={{ display: 'block', color: '#fff', marginBottom: '0.4rem', fontSize: '1.05rem' }}>Екстрене видалення назавжди</strong>
                                <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.9rem' }}>Миттєве фізичне знищення коду та БД без можливості відновлення.</span>
                              </div>
                              <button onClick={() => handleDeleteRepoForever(selectedRepo.id, selectedRepo.name)} style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.6rem 1.2rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                Знищити назавжди
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {editingFile ? (
                        <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', overflow: 'hidden' }}>
                          <div style={{ padding: '0.8rem 1rem', background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Редагування: {editingFile.path}</span>
                            <button onClick={() => setEditingFile(null)} style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer' }}>Закрити</button>
                          </div>
                          <div style={{ padding: '1rem' }}>
                            <textarea
                              value={editingFile.content}
                              readOnly={false}
                              onChange={(e) => setEditingFile({ ...editingFile, content: e.target.value })}
                              style={{ width: '100%', minHeight: '300px', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', color: '#e5e7eb', fontFamily: 'monospace', fontSize: '0.9rem', padding: '1rem', borderRadius: '4px', boxSizing: 'border-box' }}
                            />
                              <div style={{ marginTop: '1rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
                                <input 
                                  type="text" 
                                  value={commitMessage}
                                  onChange={(e) => setCommitMessage(e.target.value)}
                                  placeholder="Повідомлення комміту"
                                  style={{ flex: 1, padding: '0.6rem', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '4px', color: '#fff' }}
                                />
                                <button 
                                  onClick={handleSaveFile}
                                  disabled={savingFile}
                                  className="btn-primary"
                                  style={{ padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                                >
                                  {savingFile ? <Loader2 className="animate-spin" size={16} /> : 'Зберегти зміни'}
                                </button>
                              </div>
                          </div>
                        </div>
                      ) : repoReadme && (
                        <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', overflow: 'hidden' }}>
                          <div style={{ padding: '0.8rem 1rem', background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(255,255,255,0.08)', fontWeight: 600, fontSize: '0.9rem' }}>
                            README.md
                          </div>
                          <div 
                            style={{ padding: '1.5rem', color: '#e5e7eb', lineHeight: 1.6, fontSize: '0.95rem' }}
                            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(repoReadme, { async: false }) as string) }}
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
                  {/* Tabs */}
                    <div style={{ display: 'flex', gap: '1rem', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '0.5rem', marginBottom: '0.5rem' }}>
                      <button 
                        onClick={() => setActiveTab('all')}
                        style={{ background: 'transparent', border: 'none', color: activeTab === 'all' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: activeTab === 'all' ? 600 : 400, borderBottom: activeTab === 'all' ? '2px solid #8b5cf6' : '2px solid transparent', paddingBottom: '0.4rem', fontSize: '0.95rem' }}
                      >
                        Всі
                      </button>
                      <button 
                        onClick={() => setActiveTab('public')}
                        style={{ background: 'transparent', border: 'none', color: activeTab === 'public' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: activeTab === 'public' ? 600 : 400, borderBottom: activeTab === 'public' ? '2px solid #10b981' : '2px solid transparent', paddingBottom: '0.4rem', fontSize: '0.95rem' }}
                      >
                        Публічні
                      </button>
                      <button 
                        onClick={() => setActiveTab('private')}
                        style={{ background: 'transparent', border: 'none', color: activeTab === 'private' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: activeTab === 'private' ? 600 : 400, borderBottom: activeTab === 'private' ? '2px solid #f59e0b' : '2px solid transparent', paddingBottom: '0.4rem', fontSize: '0.95rem' }}
                      >
                        Приватні
                      </button>
                      <button 
                        onClick={() => setActiveTab('mirror')}
                        style={{ background: 'transparent', border: 'none', color: activeTab === 'mirror' ? '#fff' : 'rgba(255,255,255,0.5)', cursor: 'pointer', fontWeight: activeTab === 'mirror' ? 600 : 400, borderBottom: activeTab === 'mirror' ? '2px solid #0ea5e9' : '2px solid transparent', paddingBottom: '0.4rem', fontSize: '0.95rem' }}
                      >
                        Дзеркала
                      </button>
                    </div>

                  {repos.filter(r => {
                    if (activeTab === 'all') return true;
                    if (activeTab === 'public') return !r.is_private;
                    if (activeTab === 'private') return r.is_private;
                    if (activeTab === 'mirror') return r.is_mirror;
                    return true;
                  }).map((repo: any) => (
                    <div 
                      key={repo.id}
                      style={{ 
                        display: 'flex', 
                        flexDirection: 'column', 
                        gap: '1rem', 
                        padding: '1.5rem', 
                        background: 'rgba(255,255,255,0.01)', 
                        border: '1px solid rgba(255,255,255,0.06)', 
                        borderRadius: '12px',
                        transition: 'border-color 0.2s',
                      }}
                    >
                      {/* Top row */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            <h4 style={{ margin: 0, fontSize: '1.2rem', color: '#60a5fa', fontWeight: 700 }}>
                                <span 
                                  onClick={() => handleSelectRepo(repo)}
                                  style={{ cursor: 'pointer' }}
                                  onMouseOver={(e) => e.currentTarget.style.textDecoration = 'underline'}
                                  onMouseOut={(e) => e.currentTarget.style.textDecoration = 'none'}
                                >
                                  {repo.name}
                                </span>
                            </h4>
                          </div>
                          {repo.description && (
                            <p style={{ margin: '0.4rem 0 0 0', color: 'rgba(255,255,255,0.6)', fontSize: '0.9rem' }}>
                              {repo.description}
                            </p>
                          )}
                          <div style={{ marginTop: '0.8rem', display: 'flex', gap: '0.5rem' }}>
                            {repo.is_private ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}>
                                <Lock size={12} /> Приватний
                              </span>
                            ) : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}>
                                <Globe size={12} /> Публічний
                              </span>
                            )}
                            {repo.is_mirror && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'rgba(14, 165, 233, 0.1)', color: '#0ea5e9', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600 }}>
                                Дзеркало
                              </span>
                            )}
                          </div>
                        </div>
                          <button 
                            onClick={() => handleDeleteRepo(repo.id, repo.name)}
                            style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', color: '#ef4444', padding: '0.4rem 0.6rem', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.85rem' }}
                          >
                            <Trash2 size={14} /> Видалити
                          </button>
                      </div>

                      {/* Clone command URLs */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(0,0,0,0.15)', padding: '0.8rem 1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.03)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.85rem' }}>
                          <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>SSH Clone URL:</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{repo.clone_url_ssh}</code>
                            <button 
                              onClick={() => handleCopyCloneUrl(repo.clone_url_ssh)}
                              style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer' }}
                              title="Копіювати URL"
                            >
                              {copiedCloneUrl === repo.clone_url_ssh ? <Check size={14} style={{ color: '#10b981' }} /> : <Clipboard size={14} />}
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.85rem', borderTop: '1px solid rgba(255,255,255,0.04)', paddingTop: '0.4rem' }}>
                          <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>HTTP Clone URL:</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <code style={{ color: '#06b6d4', fontFamily: 'monospace' }}>{repo.clone_url_http}</code>
                            <button 
                              onClick={() => handleCopyCloneUrl(repo.clone_url_http)}
                              style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer' }}
                              title="Копіювати URL"
                            >
                              {copiedCloneUrl === repo.clone_url_http ? <Check size={14} style={{ color: '#10b981' }} /> : <Clipboard size={14} />}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}
          </section>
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
