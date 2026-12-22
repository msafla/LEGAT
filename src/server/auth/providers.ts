import { Client } from 'ldapts';
import type { Entry } from 'ldapts';
import * as client from 'openid-client';
import { isLoopbackUrl, type Config } from '../config';
import { AppError } from '../http/errors';

/**
 * Identity provider service boundaries.
 *
 * The rest of the server only depends on these interfaces, never on ldapts or
 * openid-client directly. Tests inject fictive in-memory providers; production
 * wiring builds the real ones from `Config.auth` via `createProviderRegistry`.
 */

export type ProviderIdentity = {
  /** Stable, provider-unique subject (LDAP entry DN, OIDC `sub`). */
  subject: string;
  displayName: string;
  email?: string | undefined;
};

export interface PasswordProvider {
  /**
   * Verifies a username/password pair against the directory.
   * Throws AppError(401, 'invalid_credentials') on any verification failure so
   * callers cannot distinguish unknown users from wrong passwords.
   */
  authenticate(username: string, password: string): Promise<ProviderIdentity>;
}

export type OidcTransactionData = {
  state: string;
  nonce: string;
  codeVerifier: string;
};

export type StoredOidcTransaction = {
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
};

export interface OidcProviderBoundary {
  /** Builds the authorization redirect and the transaction to store server-side. */
  beginAuthorization(redirectUri: string): Promise<{
    authorizationUrl: string;
    transaction: OidcTransactionData;
  }>;
  /**
   * Exchanges the callback for a verified identity. `expectedState` must match
   * the state stored server-side; the implementation must validate state,
   * nonce and PKCE before returning any claim.
   */
  completeAuthorization(
    callbackUrl: URL,
    transaction: StoredOidcTransaction,
    expectedState: string,
  ): Promise<ProviderIdentity>;
}

export type ProviderRegistry = {
  password: Record<string, PasswordProvider>;
  oidc?: OidcProviderBoundary;
};

function invalidCredentials(): AppError {
  return new AppError(401, 'invalid_credentials', 'Invalid username or password');
}

/** RFC 4515 filter escaping: \, *, (, ) and NUL must never reach the filter raw. */
export function escapeLdapFilter(value: string): string {
  return value.replace(
    /[\\*()\0]/g,
    (char) => `\\${char.charCodeAt(0).toString(16).padStart(2, '0')}`,
  );
}

export type LdapUrlParts = {
  /** Protocol/host/port only, as required by ldapts ClientOptions.url. */
  origin: string;
  baseDn: string;
  attribute: string;
  scope: 'base' | 'one' | 'sub';
};

/**
 * Parses the RFC 4516-style LDAP URL from `ASTREE_LDAP_URL`:
 * `ldaps://host:port/<baseDn>?<attribute>?<scope>` (attribute defaults to
 * `uid`, scope to `sub`). Cleartext `ldap://` is only accepted on loopback.
 */
export function parseLdapUrl(raw: string): LdapUrlParts {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('invalid LDAP URL');
  }
  if (url.protocol !== 'ldap:' && url.protocol !== 'ldaps:') {
    throw new Error('LDAP URL must use ldap:// or ldaps://');
  }
  if (url.protocol === 'ldap:' && !isLoopbackUrl(url)) {
    throw new Error('non-loopback LDAP URL requires ldaps://');
  }
  if (url.username || url.password || url.hash) {
    throw new Error('LDAP URL must not contain credentials or a fragment');
  }
  const baseDn = decodeURIComponent(url.pathname.replace(/^\//, '')).trim();
  if (!baseDn) throw new Error('LDAP URL requires a base DN path');
  const query = url.search.replace(/^\?/, '');
  const parts = query === '' ? [] : query.split('?');
  if (parts.length > 2) throw new Error('LDAP URL query must be <attribute>?<scope>');
  const attribute = parts[0] || 'uid';
  const scope = parts[1] || 'sub';
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(attribute)) {
    throw new Error('LDAP URL attribute is invalid');
  }
  if (scope !== 'base' && scope !== 'one' && scope !== 'sub') {
    throw new Error('LDAP URL scope must be base, one or sub');
  }
  return { origin: `${url.protocol}//${url.host}`, baseDn, attribute, scope };
}

function firstValue(value: Entry[string] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (Array.isArray(value)) {
    const first: unknown = value[0];
    if (typeof first === 'string') return first;
    if (Buffer.isBuffer(first)) return first.toString('utf8');
  }
  return undefined;
}

export type LdapProviderOptions = {
  url: string;
  /** Optional service account used for the entry search (ASTREE_LDAP_BIND_DN). */
  bindDn?: string | undefined;
  bindPassword?: string | undefined;
  timeoutMs?: number;
};

/**
 * LDAP bind authentication: search the entry DN by attribute, then bind as
 * that DN with the presented password. Without a service account the search
 * is anonymous, so the directory must allow it; otherwise set
 * ASTREE_LDAP_BIND_DN / ASTREE_LDAP_BIND_PASSWORD.
 */
export class LdapPasswordProvider implements PasswordProvider {
  private readonly parts: LdapUrlParts;

  constructor(private readonly options: LdapProviderOptions) {
    this.parts = parseLdapUrl(options.url);
  }

  async authenticate(username: string, password: string): Promise<ProviderIdentity> {
    const client = new Client({
      url: this.parts.origin,
      timeout: this.options.timeoutMs ?? 10_000,
      connectTimeout: this.options.timeoutMs ?? 5_000,
    });
    try {
      if (this.options.bindDn) {
        try {
          await client.bind(this.options.bindDn, this.options.bindPassword ?? '');
        } catch {
          throw new AppError(503, 'provider_unavailable', 'LDAP service bind failed');
        }
      }
      let entries: Entry[];
      try {
        const result = await client.search(this.parts.baseDn, {
          scope: this.parts.scope,
          filter: `(${this.parts.attribute}=${escapeLdapFilter(username)})`,
          attributes: ['displayName', 'cn', 'mail'],
          sizeLimit: 2,
        });
        entries = result.searchEntries;
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(503, 'provider_unavailable', 'LDAP directory is unreachable');
      }
      // Exactly one entry must match: zero (unknown user) and several
      // (ambiguous attribute) both fail with the same generic error.
      if (entries.length !== 1) throw invalidCredentials();
      const entry = entries[0] as Entry;
      try {
        await client.bind(entry.dn, password);
      } catch {
        throw invalidCredentials();
      }
      return {
        subject: entry.dn,
        displayName: firstValue(entry.displayName) ?? firstValue(entry.cn) ?? username,
        email: firstValue(entry.mail),
      };
    } finally {
      try {
        await client.unbind();
      } catch {
        // Unbind failures after a completed authentication are harmless.
      }
    }
  }
}

export type OidcProviderOptions = {
  issuer: string;
  clientId: string;
  clientSecret?: string | undefined;
};

function stringClaim(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * OpenID Connect authorization code flow with PKCE (S256), state and nonce,
 * built on openid-client v6. Discovery is lazy and cached. Plain-http issuers
 * are only allowed on loopback (development); production requires https.
 */
export class OpenIdConnectProvider implements OidcProviderBoundary {
  private configurationPromise: Promise<client.Configuration> | undefined;

  constructor(private readonly options: OidcProviderOptions) {}

  private configuration(): Promise<client.Configuration> {
    if (!this.configurationPromise) {
      const pending = this.discover();
      this.configurationPromise = pending;
      // Only a success is cached: an identity provider that was down for one
      // attempt must not block every later login until the server restarts.
      pending.catch(() => {
        if (this.configurationPromise === pending) this.configurationPromise = undefined;
      });
    }
    return this.configurationPromise;
  }

  private async discover(): Promise<client.Configuration> {
    let issuer: URL;
    try {
      issuer = new URL(this.options.issuer);
    } catch {
      throw new Error('invalid OIDC issuer URL');
    }
    if (issuer.protocol !== 'https:' && !(issuer.protocol === 'http:' && isLoopbackUrl(issuer))) {
      throw new Error('OIDC issuer requires https (http is allowed on loopback only)');
    }
    const metadata = this.options.clientSecret
      ? { client_secret: this.options.clientSecret }
      : undefined;
    const insecure = issuer.protocol === 'http:';
    return client.discovery(issuer, this.options.clientId, metadata, undefined, {
      execute: insecure ? [client.allowInsecureRequests] : [],
    });
  }

  async beginAuthorization(redirectUri: string): Promise<{
    authorizationUrl: string;
    transaction: OidcTransactionData;
  }> {
    const config = await this.configuration();
    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
    const authorizationUrl = client.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: 'openid profile email',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return {
      authorizationUrl: authorizationUrl.toString(),
      transaction: { state, nonce, codeVerifier },
    };
  }

  async completeAuthorization(
    callbackUrl: URL,
    transaction: StoredOidcTransaction,
    expectedState: string,
  ): Promise<ProviderIdentity> {
    const config = await this.configuration();
    let tokens: Awaited<ReturnType<typeof client.authorizationCodeGrant>>;
    try {
      tokens = await client.authorizationCodeGrant(config, callbackUrl, {
        expectedState,
        expectedNonce: transaction.nonce,
        pkceCodeVerifier: transaction.codeVerifier,
        idTokenExpected: true,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(401, 'oidc_exchange_failed', 'OIDC authorization code exchange failed');
    }
    const claims = tokens.claims();
    const subject = stringClaim(claims?.sub);
    if (!claims || !subject) {
      throw new AppError(401, 'oidc_claims_missing', 'OIDC identity token has no subject');
    }
    return {
      subject,
      displayName:
        stringClaim(claims.name) ??
        stringClaim(claims.preferred_username) ??
        stringClaim(claims.email) ??
        subject,
      email: stringClaim(claims.email),
    };
  }
}

/**
 * Builds the production provider registry from configuration. Optional
 * LDAP service-account settings are loaded into `AuthConfig` by `loadConfig`.
 */
export function createProviderRegistry(config: Config): ProviderRegistry {
  const registry: ProviderRegistry = { password: {} };
  for (const name of config.auth.providers) {
    if (name === 'ldap') {
      if (!config.auth.ldapUrl) throw new Error('ASTREE_LDAP_URL is required for LDAP');
      registry.password.ldap = new LdapPasswordProvider({
        url: config.auth.ldapUrl,
        bindDn: config.auth.ldapBindDn,
        bindPassword: config.auth.ldapBindPassword,
      });
    } else if (name === 'oidc') {
      if (!config.auth.oidcIssuer || !config.auth.oidcClientId) {
        throw new Error('ASTREE_OIDC_ISSUER and ASTREE_OIDC_CLIENT_ID are required for OIDC');
      }
      registry.oidc = new OpenIdConnectProvider({
        issuer: config.auth.oidcIssuer,
        clientId: config.auth.oidcClientId,
        clientSecret: config.auth.oidcClientSecret,
      });
    }
  }
  return registry;
}
