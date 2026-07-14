export interface User {
  user_id: string;
  username: string;
  gpg_fingerprint: string;
  is_admin: boolean;
  email?: string;
  bio?: string;
}

export interface Repository {
  id: string;
  name: string;
  description: string | null;
  is_private: boolean;
  is_mirror: boolean;
  clone_url_ssh: string;
  clone_url_http: string;
  created_at: string;
}

export interface RepoTreeItem {
  mode: string;
  node_type: string;
  hash: string;
  name: string;
}

export interface Commit {
  hash: string;
  author: string;
  date: string;
  message: string;
}
