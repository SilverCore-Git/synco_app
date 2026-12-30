import { describe, expect, test } from 'bun:test';
import { parseLoginReturn } from './loginReturn';

const CB = 'fr.silvercore.synco://callback';

describe('parseLoginReturn', () => {
    test('code de la demande en cours, avec ou sans barre finale', () => {
        expect(parseLoginReturn(`${CB}?code=abc&state=s1`, 's1')).toEqual({ code: 'abc' });
        // Forme réellement renvoyée par Keycloak 26.
        expect(parseLoginReturn(`${CB}/?state=s1&session_state=x&iss=https%3A%2F%2Fkc&code=a.b.c`, 's1')).toEqual({ code: 'a.b.c' });
    });

    test('erreur de Keycloak rendue, pour ne pas attendre le délai maximal', () => {
        expect(parseLoginReturn(`${CB}/?error=temporarily_unavailable&error_description=authentication_expired&state=s1`, 's1'))
            .toEqual({ error: 'temporarily_unavailable' });
    });

    test('state absent ou différent : ignoré, code comme erreur', () => {
        expect(parseLoginReturn(`${CB}?code=abc&state=autre`, 's1')).toBeNull();
        expect(parseLoginReturn(`${CB}?code=abc`, 's1')).toBeNull();
        expect(parseLoginReturn(`${CB}?error=access_denied`, 's1')).toBeNull();
        expect(parseLoginReturn(`${CB}?error=access_denied&state=autre`, 's1')).toBeNull();
        expect(parseLoginReturn(`${CB}?code=abc&state=`, '')).toBeNull();
    });

    test('lien illisible ou sans réponse : ignoré', () => {
        expect(parseLoginReturn('pas un lien', 's1')).toBeNull();
        expect(parseLoginReturn(`${CB}?state=s1`, 's1')).toBeNull();
    });
});
