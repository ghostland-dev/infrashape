# Export D2, téléchargement et titres courts

Date : 2026-12-07. Le canevas React Flow reste le diagramme vivant. Mermaid et D2 sont des sources texte, copiées ou téléchargées.

## Objectif

Pouvoir copier et télécharger le graphe affiché en Mermaid et en D2, avec des titres courts.

## Hors périmètre

- Rendre Mermaid ou D2 dans le canevas.
- Animer autrement que le flash de nœud déjà en place.
- Embarquer les icônes SVG dans le source Mermaid ou D2. Les icônes de catégorie restent le lot icônes, sur les nœuds React Flow.
- Renommer les recettes du générateur.
- Panneau Problems, prompts, modèle local, API, MCP, SaaS.

## Export D2

`toD2(graph: Graph, direction: 'LR' | 'TB' = 'LR'): string` dans `src/core/d2.ts`.

La première ligne est `direction: right` ou `direction: down`. Un graphe sans nœud ni arête ne contient que cette ligne.

Chaque nœud devient un bloc, identifiant `n` plus son index dans `graph.nodes` :

```d2
n0: "web\nservice" {
  shape: rectangle
}
```

Le texte entre guillemets est `label`, un retour ligne, puis `kind`. `"` et `\` sont échappés. Les retours ligne déjà présents dans le label ou le kind deviennent des espaces.

Forme selon `category` :

| category | shape |
| --- | --- |
| storage | cylinder |
| network | hexagon |
| external | oval |
| toute autre | rectangle |

Une arête dont les deux bouts existent s’écrit `n0 -> n1`. Avec un libellé : `n0 -> n1: "texte"`. Le libellé échappe `"` et `\`, et remplace les retours ligne par des espaces. Une arête `dashed` ajoute un bloc :

```d2
n0 -> n1: "label" {
  style.stroke-dash: 3
}
```

Sans libellé, le bloc suit directement la flèche : `n0 -> n1 { style.stroke-dash: 3 }`.

`toMermaid` ne change pas. Il n’écrit pas `graph.title`. Les titres courts apparaissent dans l’en-tête du volet, pas dans le source.

## Boutons

Dans l’en-tête du volet diagramme, à la place de l’unique bouton Mermaid :

- `Mermaid` copie `toMermaid(visibleGraph, dir)`. Toast `Mermaid copied.`
- Le bouton voisin affiche `↓`, s’appelle `Download Mermaid`, et enregistre `diagram.mmd` en `text/plain`. Toast `Mermaid downloaded.`
- `D2` copie `toD2(visibleGraph, dir)`. Toast `D2 copied.`
- Le bouton voisin affiche `↓`, s’appelle `Download D2`, et enregistre `diagram.d2` en `text/plain`. Toast `D2 downloaded.`

Si `navigator.clipboard.writeText` est absent ou rejette, la copie devient un téléchargement du même nom et le toast dit `Mermaid downloaded.` ou `D2 downloaded.` Le clic Télécharger télécharge toujours, sans passer par le presse-papiers. Aucune de ces actions ne modifie le workspace. Le graphe exporté est le graphe visible, filtres de kinds compris, comme le Mermaid actuel.

## Titres

Les titres de graphe n’utilisent plus le tiret long ni le slogan.

| Avant | Après |
| --- | --- |
| Docker Compose — services & networks | Docker Compose |
| Kubernetes — resources & relations | Kubernetes |
| Dockerfile — build stages | Dockerfile |
| Terraform — resources & dependencies | Terraform |
| Ansible — plays, roles & tasks | Ansible |
| Ansible — inventory | Ansible inventory |
| GitHub Actions — workflow | GitHub Actions |
| GitLab CI — stages & jobs | GitLab CI |
| Helm — {chart} | Helm {chart} |
| {titre} (network view) | {titre} (network) |

Si le nom de chart Helm est vide, le titre est `Helm`. L’onglet du document, dans `index.html`, est `InfraShape`.

## Tests

`tests/d2.test.ts` :

- `LR` commence par `direction: right`, `TB` par `direction: down`.
- Un nœud `storage` a `shape: cylinder` et un texte `label` puis `kind`.
- Une arête pleine est `n0 -> n1` sans bloc de style.
- Une arête pointillée dont le libellé est `a "b"` contient `style.stroke-dash: 3` et `"a \"b\""`.
- Un graphe vide ne contient que la ligne de direction.

Le test `toMermaid` existant reste vert. Un test d’analyse vérifie le titre `Docker Compose` et le suffixe ` (network)`.

## Critères de succès

Depuis l’en-tête du diagramme, le graphe visible se copie et se télécharge en `.mmd` et en `.d2`. Les titres affichés sont les formes courtes de la table.
