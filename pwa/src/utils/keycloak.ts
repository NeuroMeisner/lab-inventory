import Keycloak from 'keycloak-js'

const keycloakConfig = {
  url: import.meta.env.VITE_KEYCLOAK_URL || '/auth',
  realm: 'lab',
  clientId: 'lab-pwa',
}

export const keycloak = new Keycloak(keycloakConfig)

export async function initKeycloak(): Promise<boolean> {
  try {
    return await keycloak.init({
      onLoad: 'check-sso',
      pkceMethod: 'S256',
      checkLoginIframe: false,
      enableLogging: true,
    })
  } catch (error) {
    console.error('Keycloak init failed', error)
    return false
  }
}

export function login() {
  keycloak.login({ redirectUri: window.location.origin + '/' })
}

export function logout() {
  keycloak.logout({ redirectUri: window.location.origin + '/login' })
}

export function getToken(): string | undefined {
  return keycloak.token
}

export async function refreshToken(): Promise<string | undefined> {
  try {
    await keycloak.updateToken(30)
    return keycloak.token
  } catch (error) {
    console.error('Token refresh failed', error)
    return undefined
  }
}