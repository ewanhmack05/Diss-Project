// What of Keycloak goes through the viewer's server: signing in to the diss
// realm, and what its pages load. Not the admin console or the master realm,
// which anyone the viewer's shared with could otherwise open. Listed as what's
// let through, and with nothing Keycloak would read as another path (`..`,
// `%2e`, `;`), since it works those out after this has let them by.
export const KEYCLOAK_PATHS = String.raw`^/auth/(?:realms/diss|resources)/(?![^?]*(?:\.\.|[%;\\]))`;
