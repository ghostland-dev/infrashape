# Autofix par modèle léger

Date : 2026-12-07. Ce lot envoie les prompts du panneau Problems à un modèle choisi par l’utilisateur. Il dépend de `repairPrompt` et du panneau décrit dans `2026-12-07-problems-export-prompts-design.md`.

## Objectif

Corriger ou expliquer un constat, durcir un fichier, ou corriger tous les constats d’un fichier, avec un petit modèle local ou un modèle dans le navigateur. L’écriture dans l’éditeur passe par un aperçu.

## Hors périmètre

- Sonde automatique de l’endpoint.
- Correction de tout le workspace en un envoi.
- Diffusion jeton par jeton.
- Clé d’API, compte, facturation.
- Icônes, export D2, connecteurs de gestion de projet.

## Cible

Deux boutons dans l’en-tête du panneau Problems : `Local` et `Browser`. Le bouton actif est surligné. Le dernier choix est gardé dans `localStorage` sous la clé `infrashape:ai`.

```ts
interface AiSettings {
  target: 'local' | 'browser'
  baseUrl: string
  model: string
}
```

Valeurs initiales : `target` `local`, `baseUrl` `http://localhost:11434/v1`, `model` `llama3.2:1b`.

Un popover `Settings` édite `baseUrl` et `model`. Le modèle du navigateur est affiché en lecture seule : `Llama-3.2-1B-Instruct-q4f16_1-MLC`.

`baseUrl` est lue avec `new URL`. Elle est refusée si ce parse échoue. Toast : `The local model address is not a valid URL.` Elle est refusée si l’hôte n’est pas `localhost`, `127.0.0.1`, `::1` ou `[::1]`. Toast : `The local model address must stay on this machine.` Aucun appel n’est envoyé dans ces deux cas.

## Appel local

`POST {baseUrl sans slash final}/chat/completions`, sans en-tête d’autorisation, délai 60 secondes.

```json
{
  "model": "llama3.2:1b",
  "temperature": 0.2,
  "messages": [{ "role": "user", "content": "<prompt>" }]
}
```

Le texte retenu est `choices[0].message.content`. S’il manque, la réponse est vide.

Toasts, sans écriture de fichier :

| Situation | Toast |
| --- | --- |
| réseau ou URL injoignable | Could not reach the local model. |
| statut HTTP hors 2xx | The local model returned HTTP {status}. |
| délai dépassé | The local model timed out. |
| Stop | Cancelled. |

## Appel navigateur

Paquet `@mlc-ai/web-llm`. Le moteur est créé avec `Llama-3.2-1B-Instruct-q4f16_1-MLC`, température 0.2. WebGPU est requis : si `navigator.gpu` est absent, toast `WebGPU is not available in this browser.` et aucun téléchargement.

Le premier usage télécharge les poids, environ 879 Mo, depuis l’hôte prévu par WebLLM. Une barre affiche la progression de 0 à 100. Les usages suivants passent par le cache du paquet. Le prompt lui-même n’est pas envoyé à cet hôte. `Stop` interrompt la génération. Toast `Cancelled.`

## Prompts

Langue anglaise. Pour Harden et Fix file, un contenu d’au plus 12 000 caractères est collé sous `Full file:`. Au-delà, cette section est la seule ligne `File truncated: N character omitted.` avec `characters` si N est différent de 1. N vaut `content.length - 12000`. Contenu absent : `File content is not in the workspace.` Explain ne répète pas cette règle : il n’a pas de section fichier entier.

**Fix.** Le prompt est exactement `repairPrompt(diagnostic, content)`.

**Explain.** Même en-tête de constat que `repairPrompt` (règle, gravité, fichier, ligne, message, extrait). La première ligne est : `You explain one infrastructure-as-code finding to the engineer who owns the file. Say why it matters and what change would resolve it. Do not return a rewritten file.` Pas de section fichier entier.

**Harden.** Première ligne : `You harden one infrastructure-as-code file. Fix secrets in git, unpinned images, root users, open admin ports, missing healthchecks and resource limits when they apply to this file type. Keep behavior that is already safe. Return the full corrected file in one fenced code block and do not include other files.` Puis `File: {path}` et la section fichier, avec la même troncature.

**Fix file.** Première ligne : `You fix every finding listed below in this file. Change only what is required. Return the full corrected file in one fenced code block and do not include other files.` Puis `File: {path}`, la liste `- line {line} {severity} {rule} {message}` triée comme le panneau, puis la section fichier.

## Extraction et aperçu

`extractFence(text: string): string | null` prend le premier bloc dont la clôture ouvrante a au moins trois backticks en début de ligne, une étiquette de langage optionnelle, et une clôture fermante de même longueur. Le contenu intérieur est rendu tel quel, sans la première fin de ligne qui suit la clôture ouvrante.

Fix, Harden et Fix file ouvrent un aperçu à deux colonnes, `Current` et `Proposed`. `Apply` remplace le contenu du fichier par le texte extrait. `Cancel` ne change rien.

`Apply` est inactif quand `extractFence` renvoie `null`, ou quand le texte extrait est égal au contenu actuel. Le panneau montre alors la réponse brute. Explain n’a pas d’aperçu : la réponse brute s’affiche, avec `Copy`. Succès de copie : toast `Explanation copied.`

## Placement

Chaque ligne de problème gagne `Fix` et `Explain`, à côté de `Copy prompt`. L’en-tête du panneau gagne `Harden file` et `Fix file`, qui visent le fichier courant. `Harden file` est inactif sans fichier ouvert. `Fix file` est inactif quand ce fichier n’a aucun diagnostic. `Stop` est visible pendant l’appel et remplace l’envoi en cours. Un seul appel à la fois : un second clic est ignoré tant que le premier n’est pas fini.

## Tests

`tests/ai.test.ts`, sans DOM et sans poids de modèle.

- Explain contient la règle et `Do not return a rewritten file.`
- Harden contient le chemin et la consigne de bloc unique.
- Fix file liste chaque diagnostic dans l’ordre du panneau.
- Un contenu de 12 001 caractères dans Harden annonce `1 character omitted`.
- `extractFence` lit un bloc `typescript`, ignore un second bloc, et renvoie `null` s’il n’y a pas de clôture.
- Le corps de requête local contient le modèle, `temperature: 0.2` et le prompt en message `user`.
- Une `baseUrl` `https://example.com/v1` est refusée. `http://127.0.0.1:11434/v1` est acceptée, et l’URL d’appel est `http://127.0.0.1:11434/v1/chat/completions`.

## Critères de succès

L’utilisateur choisit `Local` ou `Browser`, envoie une des quatre tâches, et ne voit le fichier modifié qu’après `Apply` sur un bloc différent du contenu actuel.
