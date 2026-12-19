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
