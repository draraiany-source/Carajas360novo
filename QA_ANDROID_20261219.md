# Rodada 14 — APK compilado e correção de entrega legada

## Evidências da revisão d5f87784fa9b9bfcc59ee65171ba8455d29fe507
GitHub Actions: https://github.com/draraiany-source/Carajas360novo/actions/runs/50549860137
- Node 140/140; Auth/Firestore 87/87 requisições HTTP reais em emuladores; Flutter 49/49 (inclui ciclo cadastro/perfil/login/senha incorreta/descarte de token emulado, não UI completa). Análise sem erros fatais, 255 avisos/informações.
- Web debug e arquivos de manifesto/bootstrap aprovados.
- APK debug gerado: build/app/outputs/flutter-apk/app-debug.apk; SHA256 a1e445cce7d5782c801627fcbb5e88d4056a81e068dc7fc62b746bff24b53624. Arquivo descartável do runner, não disponibilizado para instalação.
- CI geral não aprovado: projeto Xcode ausente (ensaio separado PR #3), ferramenta apkanalyzer não encontrada no PATH (ID do APK não validado). Sem testes em aparelho, produção, publicação ou custos pagos.

## Correções propostas após a execução
- Verificador Android busca apkanalyzer também em ANDROID_HOME/ANDROID_SDK_ROOT, inspeciona manifesto binário compilado e confirma 6 propriedades: ID isolado, sufixo de versão, debug, nome QA, cleartext global desligado e presença de política de rede. 7 testes Python sintéticos aprovados; ainda não executado no APK real. Não altera Gradle ou identidade de produção.
- EntregaConecta antiga exibia oferta fictícia, ganhos, avaliação, status online, histórico e chegada estimada sem fonte real, e aceitava pedido inventado. Removidas afirmações e ações fictícias; preservada rota, identidade da tela e três abas; explicação honesta de indisponibilidade, navegação para pedidos/marketplace existentes. O despacho comercial continua bloqueado até existir fonte autenticada de disponibilidade, atribuição e entrega, não é uma implementação de logística real.
- Cupom: botão agora chama Clipboard.setData e só informa sucesso após concluir, com tratamento de falha. Recuperação de senha: protege contexto e estado contra widget desmontado. Teste Flutter de segurança da tela de entrega adicionado; nova compilação/testes remotos pendentes. Node 140/140 repetidos localmente; Bash sintaxe válida.
