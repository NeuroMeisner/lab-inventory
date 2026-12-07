import Keycloak from 'keycloak-js';

const keycloakConfig = {
  url: '/auth',
  realm: 'lab',
  clientId: 'lab-pwa',
};

export const keycloak = new Keycloak(keycloakConfig);

export async function initKeycloak(): Promise<boolean> {
  try {
    const authenticated = await keycloak.init({
      onLoad: 'check-sso',
      silentCheckSsoRedirectUri: window.location.origin + '/silent-check-sso.html',
      pkceMethod: 'S256',
    });
    return authenticated;
  } catch (error) {
    console.error('Keycloak init failed', error);
    return false;
  }
}

export function login() {
  keycloak.login();
}

export function logout() {
  keycloak.logout({ redirectUri: window.location.origin });
}

export function getToken(): string | undefined {
  return keycloak.token;
}

export async function refreshToken(): Promise<string | undefined> {
  try {
    await keycloak.updateToken(30);
    return keycloak.token;
  } catch (error) {
    console.error('Token refresh failed', error);
    logout();
    return undefined;
  }
}