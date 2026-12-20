# AutoLab

Acompanhamento técnico e financeiro de veículos flex. É um PWA estático, sem dependências: funciona offline e guarda os dados apenas no aparelho.

## Como usar

Sirva a pasta por HTTP(S). O service worker não funciona via `file://`.

```bash
python3 -m http.server 8080   # abra http://localhost:8080
```

No celular, publique a pasta em qualquer hospedagem estática com HTTPS (GitHub Pages, Netlify, Cloudflare Pages etc.) e use **“Adicionar à tela inicial”**.

Testes do motor de cálculo: `npm test` (Node 18+).

## Estrutura

| Arquivo | Função |
|---|---|
| `js/calc.js` | Motor de cálculo puro (ciclos, composição do tanque, médias, viabilidade) |
| `js/store.js` | Persistência (IndexedDB → localStorage → memória), pontos de restauração, backup com SHA-256 |
| `js/charts.js` | Gráficos SVG sem bibliotecas |
| `js/app.js` | Interface |
| `sw.js` | Cache offline |
| `tests/calc.test.mjs` | Testes das regras de cálculo |

## Regras de cálculo

1. **Consumo real** só existe entre dois abastecimentos completos consecutivos:
   `(hodômetro final − hodômetro inicial) ÷ Σ litros abastecidos depois do 1º cheio até o 2º (inclusive)`, com os parciais intermediários incluídos.
2. **Combustível consumido ≠ comprado.** O trecho é rodado com o que estava no tanque. A fração de etanol hidratado é simulada como um intervalo [mín, máx], usando a capacidade do tanque, mistura homogênea e consumo proporcional à distância.
3. **Classificação do ciclo:** Gasolina ou Etanol (dentro da tolerância de pureza, padrão 5%), Mistura (intervalo estreito: ciclo de transição) ou Incerta (composição desconhecida). Só ciclos puros entram nas médias de cada combustível.
4. **Médias ponderadas pelo volume:** Σ km ÷ Σ L, nunca média de km/L.
5. **Custo por km** é calculado pelo custo médio do combustível presente no tanque, e não pelo preço do combustível comprado no fechamento. O valor pago também é mostrado.
6. **Integridade:** hodômetro repetido, consumo implausível ou a marcação “houve abastecimento não registrado antes” invalidam o ciclo afetado. Esses ciclos ficam visíveis, mas fora das médias.

## Tipos de combustível

Gasolina comum, gasolina aditivada, gasolina Podium, etanol comum e etanol aditivado. O Painel mostra sempre **Gasolina total** e **Etanol total**; o ajuste **Detalhar tipos** (em Mais › Preferências ou no chip do Painel/Comparar) acrescenta as linhas de cada tipo no Painel, Histórico, Comparar e Calculadora, recalculando tudo a partir do histórico.

- Um ciclo puro é atribuído a um tipo quando ele soma ≥ 80% do volume que abasteceu o trecho (tanque cheio inicial + parciais); senão aparece como “tipos misturados”. Os totais incluem todos.
- Registros e backups antigos (`gasolina`, `etanol`) continuam válidos e contam como comum. A chave `gasolina_premium` foi mantida e agora se chama “Gasolina Podium”.

## Ranking de postos

Em Comparar › Postos (recolhido por padrão, só aparece se algum abastecimento tiver posto). Mostra R$/L (todas as compras), km/L e R$/km (ciclos puros abastecidos no posto, ≥ 80% do volume do trecho), ordenado por R$/km. Postos com menos de 3 ciclos ficam marcados como “poucos dados” e vão depois. Nomes iguais com maiúsculas, acentos ou espaços diferentes são agrupados.

## Backup

- **Backup .json** com soma SHA-256, conferida na restauração. Registros inválidos são descartados e relatados.
- **Pontos de restauração internos**: um diário e outro antes de cada restauração ou exclusão (até 10).
- **CSV** de abastecimentos e de ciclos, com `;` e vírgula decimal, prontos para Excel e Planilhas.
