import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Certificates {
  key: Buffer;
  cert: Buffer;
  /** The authority the phone has to trust, once. */
  ca: Buffer;
}

/**
 * Creates a local certificate authority on first use, then a server certificate for the
 * given addresses, renewed whenever they change or it is about to expire.
 *
 * The authority is constrained to private network addresses: even if its key leaked, it
 * could not be used to impersonate a real website to a phone that trusts it.
 */
export function ensureCertificates(dir: string, addresses: string[]): Certificates {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = (name: string) => join(dir, name);
  const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });

  if (!existsSync(file('ca.crt')) || !existsSync(file('ca.key'))) {
    writeFileSync(
      file('ca.cnf'),
      `[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = Tiltball local development CA
[ext]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, @permitted
[permitted]
permitted;IP.1 = 10.0.0.0/255.0.0.0
permitted;IP.2 = 172.16.0.0/255.240.0.0
permitted;IP.3 = 192.168.0.0/255.255.0.0
permitted;IP.4 = 127.0.0.0/255.0.0.0
permitted;DNS.1 = localhost
`,
    );
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'ca.key');
    openssl('req', '-x509', '-new', '-key', 'ca.key', '-sha256', '-days', '3650', '-config', 'ca.cnf', '-out', 'ca.crt');
    rmSync(file('server.crt'), { force: true });
  }

  if (!isCurrent(file('server.crt'), addresses)) {
    const names = ['DNS:localhost', 'IP:127.0.0.1', ...addresses.map((a) => `IP:${a}`)];
    writeFileSync(
      file('server.ext'),
      `basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${names.join(', ')}
`,
    );
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'server.key');
    openssl('req', '-new', '-key', 'server.key', '-subj', '/CN=Tiltball', '-out', 'server.csr');
    openssl(
      'x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial',
      '-sha256', '-days', '365', '-extfile', 'server.ext', '-out', 'server.crt',
    );
  }

  return {
    key: readFileSync(file('server.key')),
    cert: readFileSync(file('server.crt')),
    ca: readFileSync(file('ca.crt')),
  };
}

function isCurrent(path: string, addresses: string[]): boolean {
  if (!existsSync(path)) return false;
  const certificate = new X509Certificate(readFileSync(path));
  const expiresIn = new Date(certificate.validTo).getTime() - Date.now();
  return expiresIn > 7 * DAY_MS && addresses.every((a) => certificate.checkIP(a) !== undefined);
}
