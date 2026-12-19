# Revisão de segurança e preparação de publicação — 19/12/2026
Base: Carajas360novo eebb3e57 (consolidação documentada do antigo PR 5).
Não mesclada, não implantada. O PR de ícones 3D permanece separado.

## Alterações
- Functions: pagamento só com APP_ENV=prod, projeto oficial confirmado, PAYMENTS_ENABLED=true e credencial. IA exige adicionalmente AI_ENABLED=true. Emuladores e homologação não usam chaves reais, inclusive se presentes no processo.
- Seed aceita exclusivamente Firestore local porta 8080, ID demo-carajas360, sem configuração conflitante. O CLI, opções placeholder Web/Android/iOS e ensaios REST usam o mesmo ID demo; bundle ID permanece br.com.servicoconecta.
- Flutter valida APP_ENV/projeto antes de Firebase.initializeApp. Homologação exige configuração FlutterFire separada e FIREBASE_HOMOLOG_PROJECT igual ao ID configurado; produção exige o ID oficial. Analytics/Crashlytics Dart só são ligados em prod.
- FCM nativo tem limites de espera; Web e emuladores não tentam token FCM (notificações internas Firestore mantidas). FCM Web real ainda depende de service worker/VAPID; push nativo ainda não validado em dispositivo.
- Manifesto inclui ícones maskable existentes; metadados iOS e web exibem Carajás 360.

## Evidência desta rodada
Node v24.24.0: 38/38 testes anteriores, 52/52 após revisão (14 novos), node --check nas 3 entradas JS modificadas. Um dos testes executa o seed num subprocesso e confirma recusa antes de carregar o SDK. Testes são unitários/isolados, com dados fictícios; não acessaram Firebase ou gateways.
JSON/Plist analisados localmente: ID demo consistente em 3 configs e nome iOS/ícones no manifesto.
Flutter/Dart, SDK Android e Xcode indisponíveis nesta máquina: alterações Dart não compiladas nem executadas; não há APK/AAB/IPA ou build web novo. A revisão precisa passar pelo CI/local autorizado antes de instalar.

## Roteiro obrigatório antes de publicação
1. Usar apenas projeto demo e emuladores locais; executar flutter analyze, flutter test, integração Auth/Firestore/Storage/Functions e testes de regras para 4 papéis. Confirmar proteção de chat, alteração de titularidade e escalada de privilégios; regras não modificadas nesta rodada.
2. No projeto Firebase separado de homologação (sem contratar serviços), gerar opções FlutterFire e conferir ID em todos os arquivos nativos; não usar o oficial. APP_ENV=homolog e FIREBASE_HOMOLOG_PROJECT=<id separado>. Nunca usar credenciais de produção no ambiente de teste.
3. Validar cadastro/login/recuperação, cliente, prestador, empresa, admin, saúde, marketplace, aluguel, pedidos, chat, agenda, notificações e pagamentos sem cobrança.
4. Confirmar privacidade da VPS e HTTPS, construir web e testar a instalação PWA em dispositivos. Validar política/termos/LGPD e excluir conta.
5. Recuperar Xcode project sem alterar bundle ID, gerar AAB e IPA com assinatura autorizada, validar testes em dispositivos reais; conferir requisitos das lojas no momento do envio.
6. Produção: nova aprovação específica, backup/restauração, configuração Firebase real e app check. Integrações pagas permanecem desligadas até autorização separada. Nenhuma publicação automática.

O README/PENDENCIAS original descreve a auditoria histórica; este arquivo descreve somente a revisão atual.

## Rodada 2 — permissões e pedidos
- Corrigida incompatibilidade de createOrder: campo payoutStatus não deve ser enviado pelo cliente; backend mantém o controle. saveUser não reenvia roles protegido.
- Regras propostas: saldo de XP, plano, verificação e role não podem ser autoatribuídos; prestador começa sem validação, avaliações ou atividade; vinculação de contratos, funcionários, filiais, lojas, produtos e locações preservada; chat exige duas pessoas, participantes imutáveis e indicador de digitação próprio; avaliação deve corresponder ao prestador real; agenda preserva vínculos e campos financeiros.
- Push real no backend agora exige APP_ENV=prod, projeto oficial e PUSH_ENABLED=true, fora dos emuladores.
- Evidência: 54/54 testes Node (2 novos), sintaxe JS verificada. Matriz REST com 46 verificações de Auth/Firestore preparada para emuladores de 5 contas fictícias (cliente, prestador, empresa, outro cliente, admin). A execução sem opt-in recusou; com configuração local correta falhou na conexão (emuladores não estão instalados nesta máquina). Zero casos da matriz foram executados contra Firestore; regras novas não compiladas por Firebase CLI. Flutter também indisponível.
- Rodar em ambiente descartável com CLI já instalada: `firebase emulators:exec --only auth,firestore --project demo-carajas360 'RUN_RULES_EMULATOR=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-carajas360 node functions/rules-emulator-check.js'`. Não rodar contra instância persistente; contas e documentos fictícios são gerados. Sem deploy e sem Functions/Storage no ensaio.
- Bloqueio privacidade detectado: providers tem campos de documentos e selfies em coleção publicamente legível; admin exibe uma lista de campo diferente e não abre arquivo de fato. Próxima revisão precisa separar documentos privados, impedir URLs bearer públicas, migrar legados em cópia isolada e testar admin/Storage. Não publicar antes de resolver. Nenhum dado real foi consultado.
