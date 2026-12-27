# SisDemandas 2.4

Acompanhamento de demandas junto à concessionária de energia, com o visual do SisDiárias.

## Como abrir

| Modo | Como | Para quê |
|---|---|---|
| **Servidor** (recomendado) | Instale o [Node.js LTS](https://nodejs.org) em um computador da rede e abra `iniciar-windows.bat` (ou `node server.js`). Os demais acessam o endereço mostrado na janela. | Vários usuários, aviso entre setores, segurança real de senhas e permissões |
| **Local** | Abra `index.html` com dois cliques, no Chrome ou Edge | Testar ou usar sozinho. Os dados ficam só naquele navegador |

No primeiro acesso você cria o administrador. **Não existe senha padrão.** Marque "Carregar dados de demonstração" para testar com exemplos; depois remova em Configurações → Backup e dados.

Para levar dados do modo local ao servidor: baixe o backup em um e restaure no outro.

O Windows pode pedir liberação no firewall na primeira vez. Aceite só para redes privadas.

## Ambiente de teste

Cria dados fictícios e estes usuários, todos com a senha `123456`: `admin` (administrador) e `leandro`, `anthony` e `bruno` (operadores do setor Administrativo).

- **No navegador:** no primeiro acesso, use "Criar ambiente de teste".
- **Em rede:** abra `iniciar-teste-windows.bat`. Ele usa a porta 8081 e a pasta `dados-teste`, separada dos dados reais.

O servidor normal não oferece essa opção. Ao remover os dados de demonstração, os usuários de teste saem e o administrador precisa criar uma senha forte.

## Atualizar de versões anteriores

Pare o servidor, faça uma cópia da pasta `dados`, substitua os demais arquivos pelos da 2.4 e inicie de novo. A base é convertida sozinha, e a antiga fica em `dados/backups` com o nome `base-antes-da-migracao-v…json`. Backups das versões anteriores também podem ser restaurados.

- Vindo da 1.9 ou anterior: os 19 municípios marcados com NÃO na planilha ficam inativos, menos os que já têm parceiro preenchido. As demandas internas de exemplo são excluídas. O módulo de demandas internas é desativado, a menos que exista alguma interna real. Demandas já encerradas ficam sem motivo.
- As UCs e demais referências vinculadas a demandas viram linhas de "Referências", com número e identificação no valor; a demanda contratada e a solicitada viram linhas próprias. Ficam só na base antiga: referências sem nenhuma demanda e os campos endereço, classe, subgrupo, modalidade, tensão, medidor, situação, data da solicitação, observação e histórico de alterações.
- Vindo da 1.0 ou 1.1: o assunto passa para o início da descrição.
- Vindo da 1.0 ou 1.1: o início da contagem vira a data do pedido, o vencimento vira o prazo informado e a conclusão vira a data da realização. A contagem em dias (úteis ou corridos) deixa de ser guardada na demanda.
- Vindo da 1.0: a prioridade é descartada, o município vem da primeira UC vinculada e a pasta fica vazia até você editar a demanda.

## Regras que o sistema aplica

- **Nomenclatura:** definida em Configurações → Nomenclatura, com os marcadores `{SEQ}`, `{ANO}`, `{AA}`, `{MES}`, `{MUN}`, `{PASTA}`, `{SETOR}` e `{NAT}`. Vale para as próximas demandas; o código não muda depois do cadastro. A sequência é única para todos os municípios e pastas.
- **Municípios:** têm parceiro, município, CNPJ, ativo e regional. O CNPJ é opcional, vem em branco e tem os dígitos conferidos; a importação da planilha não mexe nele. A regional e o ativo já vêm cadastrados; Jacuípe vem ativo e sem regional. O parceiro vem vazio. Em Cadastros Base → Municípios, "Importar planilha" lê um .xlsx com as colunas PARCEIRO, MUNICIPIO, ATIVO (SIM ou NÃO) e REGIONAL, na aba MUN ou na primeira. Quem não está na planilha não muda. Uma linha inválida cancela a importação inteira.
- **Município e pasta:** não mudam depois que a demanda é criada. A exceção são demandas antigas sem um deles, que podem ser completadas uma vez.
- **Referências:** cada demanda aceita várias linhas, com a referência (dropdown) e o valor (texto livre). O cadastro da referência tem só descrição e ativo, em Cadastros Base → Referências. Inativa sai do dropdown, mas continua nas demandas que já a usam.
- **Demandas internas:** módulo que vem desativado; ative em Configurações → Módulos. Com ele desativado, não há novas internas nem associações na tela, e o Recebimento no Setor sai do menu e do painel. As internas existentes continuam e ainda podem ser recebidas pela lista de demandas.
- **Datas:** pedido (obrigatória), prazo informado (opcional) e realização. Sem prazo, a demanda não entra em atraso. Mudar um prazo já informado exige permissão e justificativa.
- **Prazo padrão do tipo:** só sugere uma data no cadastro. Dias úteis pulam sábado, domingo e feriados ativos em Cadastros Base → Feriados. Vêm ativos os nacionais e os estaduais de Alagoas; Carnaval e Corpus Christi vêm desligados, e os municipais precisam ser incluídos.
- **Encerrar e reabrir:** encerrar pergunta "Demanda atendida?". Com "Sim", pede a data da realização. Com "Não", pede o motivo (Negado (Débito), Deficiência Técnica e outros, editáveis em Cadastros Base → Motivos de encerramento), e o atraso é contado até o dia do encerramento. Resultado e comprovantes são opcionais nos dois casos. "Atendido" é um motivo fixo, gravado na resposta "Sim". Encerrar bloqueia a demanda. Reabrir pede o motivo e a senha de quem está usando o sistema, e limpa o motivo do encerramento e a data da realização.
- **Anexos:** tamanho máximo (de 1 a 100 MB, inicialmente 20) e tipos aceitos em Configurações → Anexos. O conteúdo do arquivo também é conferido. A mudança não afeta anexos já gravados.
- **Prazos padrão dos tipos** são valores iniciais de exemplo, não prazos regulatórios. Confira com a ANEEL e com seus contratos.
- **Externa** depende da concessionária, tem protocolo e fica no setor de quem cadastra. **Interna** tem setor de destino, responsável no cadastro, associação e encaminhamento.
- **Recebimento:** a demanda interna chega ao setor como "Aguardando recebimento". Todos os usuários ativos do setor são avisados. Quem confirma fica registrado, e o remetente recebe o retorno. Encaminhar a outro setor reinicia o recebimento.
- **Relatórios:** atrasos, serviços realizados e desempenho por usuário, com filtro por mês ou período, impressão e CSV. O período vale para o prazo informado nos atrasos e para a data da realização nos outros dois. Serviço realizado é toda demanda com data da realização ou encerrada, atendida ou não, menos as canceladas; o filtro de motivo separa os casos.
- **Desempenho por usuário:** só para administradores e gestores; mude em Configurações → Permissões por perfil. A demanda conta para o responsável. Sem responsável, a externa conta para quem cadastrou, e a interna aparece como "Sem responsável". Pendentes são sempre os de hoje, sem relação com o período.
- **Associações:** relacionada, depende de, originou e duplicada, com ao menos uma demanda interna. Encerrar com dependência em aberto pede confirmação.
- **Atraso:** contado do prazo informado até a realização (ou até o encerramento, se não atendida), ou até hoje se ainda não houver.

## Segurança

- Senhas em PBKDF2-SHA256, 600 mil iterações, sal aleatório de 16 bytes por usuário. O hash nunca é enviado às telas; só aparece no arquivo de backup.
- Bloqueio progressivo após 5 erros (30 s, dobrando até 15 min) e limite por endereço de rede.
- Senha provisória gerada pelo sistema, com troca obrigatória na primeira entrada.
- Sessão em cookie HttpOnly e SameSite, encerrada após 20 min sem uso, ou na hora se a conta for inativada ou a senha redefinida.
- Permissões conferidas no servidor a cada ação. Anexos só abrem para quem pode ver a demanda.
- **HTTPS:** sem ele, senhas trafegam abertas na rede. Crie a pasta `certificado` com `cert.pem` e `key.pem` e reinicie. Atrás de um proxy HTTPS, use `COOKIE_SEGURO=1`.
- No **modo local**, quem tem acesso ao navegador consegue ler e alterar os dados. As senhas ali organizam o uso, mas não protegem.

## Dados e cópias

Tudo fica na pasta `dados`: `base.json`, `anexos/` e `backups/` (cópia diária da base, últimas 30). As cópias diárias não incluem os anexos: copie a pasta `dados` inteira para outro disco com regularidade.

Variáveis: `PORTA` (8080), `HOST` (0.0.0.0), `DADOS` (./dados).

## Impressão

Os relatórios saem em A4 paisagem e a ficha da demanda em A4 retrato, só em preto, sem fundos, com cabeçalho repetido e número de página. Use Chrome ou Edge atualizados. Na janela de impressão, deixe "Cabeçalhos e rodapés" desmarcado.

## Código

```
server.js              Servidor HTTP/HTTPS, sessões, gravação e anexos (sem dependências)
js/core/service.js     Regras e permissões (o mesmo arquivo roda no servidor e no modo local)
js/core/municipios.js  Municípios iniciais, siglas, regionais e ativos
js/core/prazos.js      Dias úteis, corridos, feriados e atraso
js/core/security.js    Hash, bloqueio e escape (vindo do SisDiárias, reforçado)
js/transporte.js       Acesso aos dados: servidor ou navegador
js/base.js, app.js, telas.js, relatorio.js    Interface
tests/                 npm test
ferramentas/           npm install && npm run css (só ao mudar o visual)
```
