# Panneau Problems, export et prompts de réparation

Date : 2026-12-07. Lot 1 du cycle de remédiation. Le modèle local viendra dans une spec suivante et consommera le même prompt.

## Objectif

Rendre chaque diagnostic actionnable depuis le panneau Problems : le lire dans une liste groupée, l’exporter, et copier un prompt de réparation prêt à coller dans n’importe quel modèle.

## Hors périmètre

- Appeler un modèle, local ou distant, et écrire son résultat dans l’éditeur.
- Correctifs déterministes, renommage, duplication.
- Système d’icônes (design déjà validé sur le composant et le placement, spec séparée).
- API, MCP, comptes, facturation, connecteurs de gestion de projet.

## Contexte

`Diagnostic` porte `file`, `line`, `endLine?`, `severity`, `message`, `rule`. Le panneau filtre par gravité et par périmètre (fichier courant ou workspace), puis saute à la ligne au clic. L’interface est en anglais. `download` dans `src/ui/store.ts` déclenche un téléchargement navigateur.

## Architecture

Toute la logique de texte vit dans `src/core/report.ts`, sans DOM.

```ts
interface ReportFilter {
  scope: 'file' | 'all';
  activePath?: string;
  severities: Array<'error' | 'warning' | 'info'>;
}

function repairPrompt(diagnostic: Diagnostic, content: string | undefined): string
function toMarkdown(diagnostics: Diagnostic[], filter: ReportFilter): string
function toSarif(diagnostics: Diagnostic[], toolVersion: string): object

const TOOL_VERSION = '0.1.0'
```

`Problems` importe ces fonctions. Il reçoit `diagnostics`, `activePath`, `files`, `onJump` et `onNote`. `onNote` réutilise le toast déjà géré par `App`. Le filtre affiché est celui qui est exporté et celui dont chaque ligne copie son prompt. `scope: 'file'` sans `activePath` produit une liste vide. En `scope: 'all'`, `activePath` est ignoré.

Tri unique, partagé par le panneau, le Markdown et le SARIF : chemin de fichier croissant, puis gravité `error`, `warning`, `info`, puis ligne croissante, puis `rule` croissant.

## Prompt

Langue anglaise, parce que les messages de règles le sont déjà. Le prompt est autonome : un modèle qui ne voit pas le workspace peut répondre.

Forme exacte, champs séparés par une ligne vide. Les clôtures ci-dessous illustrent un cas sans backtick dans le contenu :

    You are fixing one infrastructure-as-code finding. Change only what is required to resolve it. Keep the rest of the file intact. Return the full corrected file in one fenced code block and do not include other files.

    Rule: DC011
    Severity: warning
    File: docker-compose.yml
    Line: 12
    Finding: "nginx:latest": avoid :latest, pin a version.

    Excerpt:
    ```
    4 | services:
    12 |   image: nginx:latest
    ```

    Full file:
    ```
    services:
      image: nginx:latest
    ```

La ligne `Finding` est `Finding: ` suivi du `message` tel quel, sans guillemets ajoutés.

L’extrait couvre 8 lignes avant la ligne du diagnostic et 8 lignes après, borné au fichier. Chaque ligne est `N | texte`, numéro 1-based, sans padding. La ligne du diagnostic est incluse.

Le fichier intégral est inclus quand `content.length` est inférieur ou égal à 12 000 caractères. Au-delà, la section `Full file` est remplacée par une seule ligne : `File truncated: <N> character omitted. The excerpt above is the only source context.` ou `characters` si `<N>` est différent de 1. `<N>` est `content.length - 12000`.

Les deux blocs de code utilisent une clôture plus longue que la plus longue suite de backticks du contenu qu’ils encadrent, avec un minimum de trois backticks, et sans étiquette de langage.

Si `content` est `undefined`, les sections `Excerpt` et `Full file` sont remplacées par la ligne `File content is not in the workspace.`

## Markdown

Nom du fichier : `infrashape-problems.md`. Type MIME : `text/markdown`.

```text
# InfraShape problems

Scope: workspace
Severities: error, warning, info

## docker-compose.yml

- **warning** `DC011` line 12 — "nginx:latest": avoid :latest, pin a version.
```

`Scope` vaut `workspace` ou `file <activePath>`. `Severities` liste les gravités cochées, dans l’ordre error, warning, info. Si aucune n’est cochée, la ligne vaut `Severities: none`. Une liste filtrée vide se termine par `No problems found.` et ne contient aucun titre de fichier.

## SARIF

Nom du fichier : `infrashape-problems.sarif.json`. Type MIME : `application/sarif+json`. Version SARIF `2.1.0`.

- `$schema` : `https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json`
- Un seul `run`. `tool.driver.name` vaut `InfraShape`. `tool.driver.version` est l’argument `toolVersion`. L’interface passe `TOOL_VERSION`.
- `results` reprend les diagnostics triés. `level` : `error` → `error`, `warning` → `warning`, `info` → `note`.
- `message.text` est le message du diagnostic. `ruleId` est `rule`.
- `locations[0].physicalLocation.artifactLocation.uri` est le chemin tel qu’il est dans le workspace, avec des `/`.
- `region.startLine` est `line`. `endLine` n’est présent que si `endLine` est défini et supérieur ou égal à `startLine`.
- `tool.driver.rules` dédoublonne par `rule`. `shortDescription.text` est l’identifiant. `fullDescription.text` est le message de la première occurrence dans la liste triée.
- Une liste vide produit `results: []` et `rules: []`.
- Le téléchargement sérialise avec `JSON.stringify(log, null, 2)` et un saut de ligne final.

## Panneau

Le panneau reste en bas. L’en-tête garde le titre `Problems`, les compteurs de gravité et les choix `Current file` / `Workspace`. Deux boutons s’ajoutent : `Export Markdown` et `Export SARIF`. Ils restent cliquables quand le filtre est vide.

La liste est groupée par fichier. L’en-tête de groupe affiche le chemin et le nombre. Une ligne affiche la pastille de gravité, le message, le badge de règle et le numéro de ligne. Le clic sur la ligne appelle `onJump`. Le bouton `Copy prompt` appelle `stopPropagation`, construit le prompt avec le contenu du fichier de même chemin, et ne change pas le fichier ouvert.

Succès de `navigator.clipboard.writeText` : `onNote('Repair prompt copied.')`. Échec, ou `navigator.clipboard` absent : téléchargement de `repair-prompt.txt` en `text/plain`, puis `onNote('Repair prompt downloaded.')`.

État vide du filtre : `No problems found.`

## Tests

`tests/report.test.ts`, vitest, sans DOM.

- Le prompt contient la règle, la gravité, le chemin, la ligne, le message et l’extrait numéroté, fenêtre de 8 lignes.
- Un contenu de 12 000 caractères inclut `Full file`. Un contenu de 12 001 caractères ne l’inclut pas et annonce `1 character omitted`.
- Un contenu `undefined` annonce `File content is not in the workspace.`
- Le Markdown groupe par fichier, respecte le tri, et le cas vide se termine par `No problems found.`
- Le SARIF mappe `info` vers `note`, pose `startLine`, omet `endLine` quand il est absent, dédoublonne les règles, et une entrée vide a `results` et `rules` vides.
- Le JSON produit est sérialisable et contient `version: "2.1.0"`.

## Critères de succès

Depuis le panneau, un problème du filtre courant se copie en un prompt collable, et le même filtre se télécharge en Markdown et en SARIF 2.1.0. Aucune de ces actions ne modifie les fichiers du workspace.
