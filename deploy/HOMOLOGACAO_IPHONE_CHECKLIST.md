# Checklist de Validação Real pelo iPhone (PWA) — Carajás 360

> **Pré-requisito:** subdomínio privado de homologação publicado na VPS Contabo via Coolify (ex.: `https://hml.carajas360.grupo360tech.com.br`) com certificado HTTPS Let's Encrypt válido (sem aviso de certificado) e projeto Firebase separado de homologação ativo.

## 1. Instalação do PWA no iPhone (Safari)
1. Abrir o link privado de homologação no **Safari** do iPhone (não usar Chrome/Instagram in-app browser para instalação no iOS).
2. Confirmar carregamento da tela inicial verde floresta (`#146B34`) + spinner dourado (`#F5C400`), **sem nenhum tom roxo** e sem erros de certificado HTTPS.
3. Tocar no botão **Compartilhar** (ícone quadrado com seta para cima) → **Adicionar à Tela de Início**.
4. Conferir nome **Carajás 360** e ícone oficial na tela inicial do iPhone.
5. Fechar o Safari e abrir o app diretamente pelo ícone da Tela de Início (modo `standalone`, sem barra de endereço).

## 2. Validação de Sessão e Navegação
- [ ] **Explorar sem conta:** abrir Home, testar grade de categorias 3D e 36 profissões, buscar por cidade/profissão, abrir perfil público.
- [ ] **Cadastro e Login:** criar conta de cliente de teste, fechar completamente o PWA no gerenciador de apps do iPhone, reabrir e confirmar **recuperação automática da sessão**.
- [ ] **Solicitação de serviço + proteção contra duplicidade:** enviar solicitação de orçamento, verificar conversa criada no Chat e notificação gerada.
- [ ] **Perfil Prestador:** cadastrar perfil, enviar foto de documento + selfie (verificar que nada fica público), conferir lista de solicitações, aceitar/recusar pedido.
- [ ] **Perfil Empresa:** cadastrar empresa, editar dados e categorias sem perder CNPJ/equipe/status, abrir Minha Loja e cadastrar produto.
- [ ] **Marketplace:** reservar produto, verificar baixa de estoque e painel de reservas do comprador/lojista (sem cobrança real).
- [ ] **Planos Comerciais:** abrir **Planos e Destaque Regional**, confirmar as **5 modalidades** (`Gratuito`, `Profissional`, `Empresarial`, `Premium`, `Publicidade e destaque regional`) **sem preços definitivos** e **sem cobrança real**.
- [ ] **Painel Admin:** aprovar/desativar empresa preservando dados, conferir análise de documentos privados, conferir todas as **9 feature flags** e confirmar **360 AI desativada**.
- [ ] **LGPD e Suporte:** abrir Termos de Uso e Política de Privacidade (`Carajás 360 | Grupo 360 Tech`, `privacidade@grupo360tech.com.br`), abrir chamado de suporte e testar exclusão de conta de teste.

## 3. Critério de Aprovação para Lançamento
Somente aprovar a janela comercial após 100% dos itens acima validados no iPhone sem erros de layout, sem travamentos e com HTTPS verde válido.
