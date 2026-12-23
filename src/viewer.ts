/**
 * Läslänk: öppnas appen på /visa/<nyckel> visas bara det delade huset. Då är detta nyckeln, annars null.
 * Allt som sparas i webbläsaren hoppas över i det läget, så att ens eget hus aldrig skrivs över.
 */
export const VIEWER: string | null = location.pathname.match(/^\/visa\/([a-f0-9]+)\/?$/)?.[1] ?? null;
