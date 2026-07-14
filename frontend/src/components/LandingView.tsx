import { Shield, Terminal, Key, Lock, Trash2, ArrowRight } from 'lucide-react';

interface LandingViewProps {
  onLoginClick: () => void;
  onRegisterClick: () => void;
}

export function LandingView({ onLoginClick, onRegisterClick }: LandingViewProps) {
  return (
    <>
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
          <button onClick={onRegisterClick} className="btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.1rem', padding: '0.8rem 1.6rem' }}>
            Зареєструватися <ArrowRight size={20} />
          </button>
          <button onClick={onLoginClick} style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.1)', color: '#fff', padding: '0.8rem 1.6rem', borderRadius: '8px', cursor: 'pointer', fontSize: '1.1rem', fontWeight: 600 }}>
            Увійти
          </button>
        </div>
      </section>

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
  );
}
