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

## Backup

- **Backup .json** com soma SHA-256, conferida na restauração. Registros inválidos são descartados e relatados.
- **Pontos de restauração internos**: um diário e outro antes de cada restauração ou exclusão (até 10).
- **CSV** de abastecimentos e de ciclos, com `;` e vírgula decimal, prontos para Excel e Planilhas.
