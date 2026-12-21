/* MATTSYSTEM V1: client presentation only. Original navigation and permission gates remain authoritative. */
(()=> {
 'use strict';
 const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
 // UI language preference: local to the browser, shared by access and account.
 // Explicit translations only; never translate business names, values, passwords or server data.
 const languages={es:'Español',en:'English',pt:'Português',gn:'Guaraní',fr:'Français'};
 const langKey='mattsystem_ui_language_v1';
 let uiLang='es';try{const saved=localStorage.getItem(langKey);if(Object.hasOwn(languages,saved))uiLang=saved;}catch(_){}
 const uiWords={
 'Idioma':['Language','Idioma','Ñe’ẽ','Langue'],
 'GESTIÓN EMPRESARIAL':['BUSINESS MANAGEMENT','GESTÃO EMPRESARIAL','ÑEMUMBA’APO ÑANGAREKO','GESTION D’ENTREPRISE'],
 'BIENVENIDO':['WELCOME','BEM-VINDO','EG̃UAHẼ PORÃITE','BIENVENUE'],
 'Iniciar sesión':['Sign in','Entrar','Eike','Connexion'],
 'Ingresá con tu cuenta para acceder al panel.':['Sign in with your account to access the dashboard.','Entre com sua conta para acessar o painel.','Eike nde kuenta rupive.','Connectez-vous pour accéder au tableau de bord.'],
 'Correo electrónico':['Email address','E-mail','Ñanduti veve','Adresse e-mail'],
 'tu@correo.com':['you@email.com','voce@email.com','nde@email.com','vous@email.com'],
 'Contraseña':['Password','Senha','Ñe’ẽñemi','Mot de passe'],
 'Ingresá tu contraseña':['Enter your password','Digite sua senha','Emoinge ne ñe’ẽñemi','Saisissez votre mot de passe'],
 'Olvidé mi contraseña':['Forgot my password','Esqueci minha senha','Cheresarái che ñe’ẽñemígui','Mot de passe oublié'],
 'Ingresar al sistema':['Sign in','Entrar no sistema','Eike sistemápe','Se connecter'],
 'Activar licencia':['Activate license','Ativar licença','Emyandy licencia','Activer la licence'],
 'Conocer planes y licencias':['View plans and licenses','Conhecer planos e licenças','Ehecha plan ha licencia','Voir les offres et licences'],
 'Acceso privado · Uso autorizado':['Private access · Authorized use','Acesso privado · Uso autorizado','Jeike ñemigua · Jeiporu oñemoneĩva','Accès privé · Usage autorisé'],
 'Términos y condiciones':['Terms and conditions','Termos e condições','Término ha condición','Conditions générales'],
 'Política de privacidad':['Privacy policy','Política de privacidade','Ñemigua rehegua','Politique de confidentialité'],
 'Preferencias de cookies':['Cookie preferences','Preferências de cookies','Cookies jeguerohory','Préférences de cookies'],
 'Cambiar a modo claro':['Switch to light mode','Mudar para modo claro','Emoambue tesakãme','Passer au mode clair'],
 'Cambiar a modo oscuro':['Switch to dark mode','Mudar para modo escuro','Emoambue pytũme','Passer au mode sombre'],
 'Mostrar contraseña':['Show password','Mostrar senha','Ehechauka ñe’ẽñemi','Afficher le mot de passe'],
 'Ocultar contraseña':['Hide password','Ocultar senha','Emokañy ñe’ẽñemi','Masquer le mot de passe'],
 '⚠ Bloq Mayús activado':['⚠ Caps Lock is on','⚠ Caps Lock ativado','⚠ Tai guasu oñemyandýma','⚠ Verr. Maj. activé'],
 'Todo tu negocio,':['Your entire business,','Todo o seu negócio,','Ne ñemuha pukukue,','Toute votre entreprise,'],
 'en un solo panel.':['in one dashboard.','em um só painel.','peteĩ panel-pe.','dans un seul tableau de bord.'],
 'Gestioná ventas, stock, clientes y tu catálogo online desde cualquier equipo, con la información siempre al día.':['Manage sales, stock, customers and your online catalog from any device, with up-to-date information.','Gerencie vendas, estoque, clientes e catálogo online de qualquer dispositivo, com informações atualizadas.','Eñangareko ñemu, stock, cliente ha catálogo rehe opa tembiporu guive.','Gérez ventes, stocks, clients et catalogue en ligne depuis tout appareil, avec des informations à jour.'],
 'Primeros pasos':['Getting started','Primeiros passos','Ñepyrũrã','Premiers pas'],
 'Recibí tu acceso':['Receive your access','Receba seu acesso','Eguerovia ne jeike','Recevez votre accès'],
 'El administrador te proporciona un enlace privado.':['Your administrator provides a private link.','O administrador fornece um link privado.','Administrador ome’ẽ ndéve peteĩ joajuha ñemigua.','Votre administrateur vous fournit un lien privé.'],
 'Creá tu contraseña':['Create your password','Crie sua senha','Ejapo ne ñe’ẽñemi','Créez votre mot de passe'],
 'Elegí una contraseña segura desde el enlace.':['Choose a secure password using the link.','Escolha uma senha segura pelo link.','Eiporavo ñe’ẽñemi hekorosãva joajuha rupive.','Choisissez un mot de passe sécurisé via le lien.'],
 'Ingresá al sistema':['Sign in to the system','Entre no sistema','Eike sistemápe','Connectez-vous au système'],
 'Iniciá sesión con tu correo y tu contraseña.':['Sign in with your email and password.','Entre com seu e-mail e senha.','Eike ne ñanduti veve ha ñe’ẽñemi rupive.','Connectez-vous avec votre e-mail et mot de passe.'],
 'Acceso protegido':['Protected access','Acesso protegido','Jeike oñeñangarekóva','Accès protégé'],
 'Copias de seguridad':['Backups','Cópias de segurança','Ñongatu jey','Sauvegardes'],
 'Soporte técnico':['Technical support','Suporte técnico','Pytyvõ técnico','Assistance technique'],
 'Si sos empleado o supervisor, pedí al Dueño un enlace de recuperación. Si sos Dueño,':['If you are an employee or supervisor, ask the owner for a recovery link. If you are the owner,','Se você é funcionário ou supervisor, peça ao proprietário um link de recuperação. Se você é o proprietário,','Nde mba’apohára térã supervisor ramo, ejerure járape joajuha jeike jeyrã. Nde jára ramo,','Si vous êtes employé ou superviseur, demandez un lien de récupération au propriétaire. Si vous êtes propriétaire,'],
 'contactá a soporte':['contact support','entre em contato com o suporte','eñe’ẽ pytyvõhápe','contactez l’assistance'],
 'para verificar tu cuenta y solicitar el enlace. No se envía un correo automático.':['to verify your account and request the link. No automatic email is sent.','para verificar sua conta e solicitar o link. Nenhum e-mail automático é enviado.','ohechajey hag̃ua nde kuenta ha ejerure joajuha. Noñemondói correo automático.','pour vérifier votre compte et demander le lien. Aucun e-mail automatique n’est envoyé.'],
 'Inicio':['Home','Início','Ñepyrũ','Accueil'],
 'Principal':['Main','Principal','Tenondegua','Principal'],
 'Notificaciones':['Notifications','Notificações','Marandu','Notifications'],
 'Ventas y pedidos':['Sales and orders','Vendas e pedidos','Ñemu ha jerure','Ventes et commandes'],
 'Ventas':['Sales','Vendas','Ñemu','Ventes'],
 'Caja':['Cash register','Caixa','Káha','Caisse'],
 'Caja de pedidos':['Order register','Caixa de pedidos','Jerure káha','Caisse commandes'],
 'Pedidos':['Orders','Pedidos','Jerure','Commandes'],
 'Carta':['Menu','Cardápio','Tembi’u rysýi','Carte'],
 'Cocina':['Kitchen','Cozinha','Kosina','Cuisine'],
 'Repartos':['Deliveries','Entregas','Ñemboguahẽ','Livraisons'],
 'Mi catálogo online':['My online catalog','Meu catálogo online','Che catálogo online','Mon catalogue en ligne'],
 'Catálogo online':['Online catalog','Catálogo online','Catálogo online','Catalogue en ligne'],
 'Catálogo':['Catalog','Catálogo','Catálogo','Catalogue'],
 'Productos e inventario':['Products and inventory','Produtos e estoque','Mba’erepy ha stock','Produits et stock'],
 'Productos':['Products','Produtos','Mba’erepy','Produits'],
 'Platos y disponibilidad':['Dishes and availability','Pratos e disponibilidade','Tembi’u oĩva','Plats et disponibilité'],
 'Inventario':['Inventory','Estoque','Stock','Stock'],
 'Stock':['Stock','Estoque','Stock','Stock'],
 'Recetas':['Recipes','Receitas','Tembi’u aporã','Recettes'],
 'Producción':['Production','Produção','Mba’eapo','Production'],
 'Compras y contactos':['Purchasing and contacts','Compras e contatos','Jogua ha contacto','Achats et contacts'],
 'Compras':['Purchases','Compras','Jogua','Achats'],
 'Proveedores':['Suppliers','Fornecedores','Mba’e me’ẽha','Fournisseurs'],
 'Clientes':['Customers','Clientes','Cliente','Clients'],
 'Finanzas':['Finance','Finanças','Viru rehegua','Finances'],
 'Movimientos (ingresos y gastos)':['Transactions (income and expenses)','Movimentações (receitas e despesas)','Viru oike ha osẽva','Mouvements (recettes et dépenses)'],
 'Movimientos':['Transactions','Movimentações','Viru jeku’e','Mouvements'],
 'Movim.':['Trans.','Movim.','Viru','Mouv.'],
 'Notas':['Notes','Notas','Kuatia’i','Notes'],
 'Cuentas por cobrar':['Receivables','Contas a receber','Viru oñeme’ẽva’erã','Créances'],
 'Informes':['Reports','Relatórios','Marandu','Rapports'],
 'Reportes':['Reports','Relatórios','Marandu','Rapports'],
 'Negocio y equipo':['Business and team','Negócio e equipe','Ñemuha ha aty','Entreprise et équipe'],
 'Empleados':['Employees','Funcionários','Mba’apohára','Employés'],
 'Sucursales':['Branches','Filiais','Ñemuha renda','Succursales'],
 'Configuración':['Settings','Configurações','Ñemboheko','Paramètres'],
 'Mi suscripción':['My subscription','Minha assinatura','Che suscripción','Mon abonnement'],
 'Herramientas':['Tools','Ferramentas','Tembiporu','Outils'],
 'Cuenta y ayuda':['Account and help','Conta e ajuda','Kuenta ha pytyvõ','Compte et aide'],
 'Mi cuenta':['My account','Minha conta','Che kuenta','Mon compte'],
 'MI CUENTA':['MY ACCOUNT','MINHA CONTA','CHE KUENTA','MON COMPTE'],
 'Guía de uso':['User guide','Guia de uso','Jeiporu rape','Guide d’utilisation'],
 'Contactar a soporte':['Contact support','Contatar suporte','Eñe’ẽ pytyvõhápe','Contacter l’assistance'],
 'Buscar apartados':['Find sections','Buscar seções','Eheka vore','Rechercher des sections'],
 'Otros módulos':['Other modules','Outros módulos','Ambue módulo','Autres modules'],
 'Versión de interfaz':['Interface version','Versão da interface','Interfaz versión','Version de l’interface'],
 'Versión 1':['Version 1','Versão 1','Versión 1','Version 1'],
 'Versión 2':['Version 2','Versão 2','Versión 2','Version 2'],
 'Versión 3':['Version 3','Versão 3','Versión 3','Version 3'],
 'Salir':['Sign out','Sair','Esẽ','Quitter'],
 'Agenda':['Schedule','Agenda','Agenda','Agenda'],
 'Agenda y ventas':['Schedule and sales','Agenda e vendas','Agenda ha ñemu','Agenda et ventes'],
 'Caja y cobros':['Cash and payments','Caixa e recebimentos','Káha ha cobro','Caisse et paiements'],
 'Encargos y retiros':['Orders and pickups','Encomendas e retiradas','Jerure ha jegueraha','Commandes et retraits'],
 'Órdenes':['Jobs','Ordens','Mba’aporã','Ordres'],
 'Órdenes de trabajo y ventas':['Work orders and sales','Ordens de serviço e vendas','Mba’aporã ha ñemu','Ordres de travail et ventes'],
 'Punto de venta':['Point of sale','Ponto de venda','Ñemu renda','Point de vente'],
 'Mi perfil':['My profile','Meu perfil','Che perfil','Mon profil'],
 'Cambiar contraseña':['Change password','Alterar senha','Emoambue ñe’ẽñemi','Changer le mot de passe'],
 'Mis dispositivos':['My devices','Meus dispositivos','Che tembiporu','Mes appareils'],
 'Cuenta y seguridad':['Account and security','Conta e segurança','Kuenta ha ñangareko','Compte et sécurité'],
 'Cuenta principal':['Main account','Conta principal','Kuenta tenondegua','Compte principal'],
 'Preferencias y herramientas':['Preferences and tools','Preferências e ferramentas','Jeguerohory ha tembiporu','Préférences et outils'],
 'Apariencia':['Appearance','Aparência','Jehecha','Apparence'],
 'Claro':['Light','Claro','Tesakã','Clair'],
 'Oscuro':['Dark','Escuro','Pytũ','Sombre'],
 'Automático':['Automatic','Automático','Automático','Automatique'],
 'Modo de trabajo':['Work mode','Modo de trabalho','Mba’apo reko','Mode de travail'],
 'Comprobar actualización':['Check for updates','Verificar atualização','Ehecha ñembopyahu','Rechercher les mises à jour'],
 'Buscar apartados y guía':['Find sections and guide','Buscar seções e guia','Eheka vore ha jeiporu rape','Rechercher des sections et le guide'],
 'Información legal':['Legal information','Informações legais','Marandu legal','Informations légales'],
 'Solicitudes y reembolsos':['Requests and refunds','Solicitações e reembolsos','Jerure ha viru jevy','Demandes et remboursements'],
 'Cerrar sesión':['Sign out','Sair','Esẽ','Déconnexion'],
 'Abrir menú':['Open menu','Abrir menu','Eipe’a menú','Ouvrir le menu'],
 'Cerrar menú':['Close menu','Fechar menu','Emboty menú','Fermer le menu'],
 'Módulos del negocio':['Business modules','Módulos do negócio','Ñemuha módulo','Modules de l’entreprise'],
 'Accesos de uso diario':['Daily shortcuts','Atalhos diários','Jeike ko’ãra','Raccourcis quotidiens'],
 'Menú del negocio':['Business menu','Menu do negócio','Ñemuha menú','Menu de l’entreprise'],
 'Mi negocio hoy':['My business today','Meu negócio hoje','Che ñemuha ko’ág̃a','Mon entreprise aujourd’hui']
 };
 Object.assign(uiWords,{
  "RESUMEN DEL NEGOCIO": [
    "BUSINESS OVERVIEW",
    "RESUMO DO NEGÓCIO",
    "ÑEMUHA MOMBYKY",
    "VUE D’ENSEMBLE"
  ],
  "¡Buen día!": [
    "Good morning!",
    "Bom dia!",
    "Mba’éichapa!",
    "Bonjour !"
  ],
  "¡Buenas tardes!": [
    "Good afternoon!",
    "Boa tarde!",
    "Ka’aru porã!",
    "Bon après-midi !"
  ],
  "¡Buenas noches!": [
    "Good evening!",
    "Boa noite!",
    "Pyhare porã!",
    "Bonsoir !"
  ],
  "Tu negocio": [
    "Your business",
    "Seu negócio",
    "Ne ñemuha",
    "Votre entreprise"
  ],
  "Sucursal activa:": [
    "Active branch:",
    "Filial ativa:",
    "Ñemuha renda:",
    "Succursale active :"
  ],
  "Nuevo movimiento": [
    "New transaction",
    "Nova movimentação",
    "Viru jeku’e pyahu",
    "Nouveau mouvement"
  ],
  "¿Qué necesitás hacer?": [
    "What do you need to do?",
    "O que você precisa fazer?",
    "Mba’épa rejapose?",
    "Que souhaitez-vous faire ?"
  ],
  "Buscar": [
    "Search",
    "Buscar",
    "Eheka",
    "Rechercher"
  ],
  "Configurar": [
    "Configure",
    "Configurar",
    "Emboheko",
    "Configurer"
  ],
  "Configurá tu negocio a tu ritmo.": [
    "Set up your business at your own pace.",
    "Configure seu negócio no seu ritmo.",
    "Emboheko ne ñemuha mbeguekatúpe.",
    "Configurez votre entreprise à votre rythme."
  ],
  "Accesos a las tareas de todos los días, según tu licencia y permisos.": [
    "Daily tasks based on your license and permissions.",
    "Acesso às tarefas diárias conforme sua licença e permissões.",
    "Jeike tembiapo ko’ãra rehe, licencia ha permiso rupive.",
    "Accès aux tâches quotidiennes selon votre licence et vos droits."
  ],
  "Operación diaria": [
    "Daily operations",
    "Operação diária",
    "Tembiapo ko’ãra",
    "Opérations quotidiennes"
  ],
  "Movimientos generales de hoy · hora de Paraguay": [
    "Today's general transactions · Paraguay time",
    "Movimentações gerais de hoje · horário do Paraguai",
    "Viru jeku’e ko’ág̃a · Paraguái aravo",
    "Mouvements généraux du jour · heure du Paraguay"
  ],
  "Ver movimientos de hoy": [
    "View today's transactions",
    "Ver movimentações de hoje",
    "Ehecha viru jeku’e ko’ág̃a",
    "Voir les mouvements du jour"
  ],
  "Revisar el día y los métodos de pago": [
    "Review the day and payment methods",
    "Revisar o dia e as formas de pagamento",
    "Ehechajey ko ára ha jehepyme’ẽ",
    "Consulter la journée et les modes de paiement"
  ],
  "Abrir Caja por sucursal": [
    "Open branch cash register",
    "Abrir caixa por filial",
    "Eipe’a káha ñemuha rendápe",
    "Ouvrir la caisse par succursale"
  ],
  "Imprimir resumen del día": [
    "Print daily summary",
    "Imprimir resumo do dia",
    "Emonguatia ára mombyky",
    "Imprimer le résumé du jour"
  ],
  "Cambiar período del resumen": [
    "Change summary period",
    "Alterar período do resumo",
    "Emoambue ára mombyky",
    "Modifier la période du résumé"
  ],
  "INGRESOS": [
    "INCOME",
    "RECEITAS",
    "VIRU OIKÉVA",
    "RECETTES"
  ],
  "Ingresos del mes": [
    "Monthly income",
    "Receitas do mês",
    "Viru oike jasy rehegua",
    "Recettes du mois"
  ],
  "GASTOS": [
    "EXPENSES",
    "DESPESAS",
    "VIRU OSẼVA",
    "DÉPENSES"
  ],
  "Gastos del mes": [
    "Monthly expenses",
    "Despesas do mês",
    "Viru osẽ jasy rehegua",
    "Dépenses du mois"
  ],
  "BALANCE": [
    "BALANCE",
    "SALDO",
    "SALDO",
    "SOLDE"
  ],
  "Balance general del mes": [
    "Monthly overall balance",
    "Saldo geral do mês",
    "Saldo jasy rehegua",
    "Solde général du mois"
  ],
  "PENDIENTE": [
    "PENDING",
    "PENDENTE",
    "OHA’ARÕVA",
    "EN ATTENTE"
  ],
  "Notas pendientes": [
    "Pending notes",
    "Notas pendentes",
    "Kuatia’i oha’arõva",
    "Notes en attente"
  ],
  "Registrados": [
    "Recorded",
    "Registrados",
    "Ojehaíva",
    "Enregistrés"
  ],
  "este mes": [
    "this month",
    "neste mês",
    "ko jasýpe",
    "ce mois-ci"
  ],
  "Positivo": [
    "Positive",
    "Positivo",
    "Positivo",
    "Positif"
  ],
  "Negativo": [
    "Negative",
    "Negativo",
    "Negativo",
    "Négatif"
  ],
  "Por cobrar o pagar": [
    "To receive or pay",
    "A receber ou pagar",
    "Viru oñeme’ẽva’erã",
    "À recevoir ou à payer"
  ],
  "Resumen inteligente": [
    "Smart summary",
    "Resumo inteligente",
    "Mombyky",
    "Résumé intelligent"
  ],
  "Informe semanal o mensual": [
    "Weekly or monthly report",
    "Relatório semanal ou mensal",
    "Marandu arapokõindy térã jasy",
    "Rapport hebdomadaire ou mensuel"
  ],
  "Período": [
    "Period",
    "Período",
    "Ára",
    "Période"
  ],
  "Período:": [
    "Period:",
    "Período:",
    "Ára:",
    "Période :"
  ],
  "Últimos 7 días": [
    "Last 7 days",
    "Últimos 7 dias",
    "7 ára ohasáva",
    "7 derniers jours"
  ],
  "Mes hasta hoy": [
    "Month to date",
    "Mês até hoje",
    "Jasy ko ára peve",
    "Mois à ce jour"
  ],
  "Imprimir / guardar PDF": [
    "Print / save PDF",
    "Imprimir / salvar PDF",
    "Emonguatia / eñongatu PDF",
    "Imprimer / enregistrer PDF"
  ],
  "Mi inicio": [
    "My home",
    "Meu início",
    "Che ñepyrũ",
    "Mon accueil"
  ],
  "Personalizar": [
    "Customize",
    "Personalizar",
    "Emboheko",
    "Personnaliser"
  ],
  "Guardar preferencias": [
    "Save preferences",
    "Salvar preferências",
    "Eñongatu jeguerohory",
    "Enregistrer les préférences"
  ],
  "Cancelar": [
    "Cancel",
    "Cancelar",
    "Heja",
    "Annuler"
  ],
  "Ingresos vs. gastos": [
    "Income vs. expenses",
    "Receitas x despesas",
    "Viru oike ha osẽva",
    "Recettes et dépenses"
  ],
  "Comparación de los últimos seis meses": [
    "Comparison of the last six months",
    "Comparação dos últimos seis meses",
    "Jasy poteĩ ohasáva",
    "Comparaison des six derniers mois"
  ],
  "Ingresos": [
    "Income",
    "Receitas",
    "Viru oikéva",
    "Recettes"
  ],
  "Gastos": [
    "Expenses",
    "Despesas",
    "Viru osẽva",
    "Dépenses"
  ],
  "Últimos movimientos": [
    "Recent transactions",
    "Últimas movimentações",
    "Viru jeku’e ipyahúva",
    "Derniers mouvements"
  ],
  "Actividad financiera reciente": [
    "Recent financial activity",
    "Atividade financeira recente",
    "Viru rehegua ipyahúva",
    "Activité financière récente"
  ],
  "Ver todos": [
    "View all",
    "Ver todos",
    "Ehecha opavave",
    "Tout voir"
  ],
  "FECHA": [
    "DATE",
    "DATA",
    "ÁRA",
    "DATE"
  ],
  "DESCRIPCIÓN": [
    "DESCRIPTION",
    "DESCRIÇÃO",
    "ÑEMYESAKÃ",
    "DESCRIPTION"
  ],
  "TIPO": [
    "TYPE",
    "TIPO",
    "TIPO",
    "TYPE"
  ],
  "IMPORTE": [
    "AMOUNT",
    "VALOR",
    "VIRU",
    "MONTANT"
  ],
  "Todavía no hay movimientos.": [
    "No transactions yet.",
    "Ainda não há movimentações.",
    "Ndaipóri gueteri viru jeku’e.",
    "Aucun mouvement pour le moment."
  ],
  "CONTROL FINANCIERO": [
    "FINANCIAL CONTROL",
    "CONTROLE FINANCEIRO",
    "VIRU ÑANGAREKO",
    "GESTION FINANCIÈRE"
  ],
  "Nuevo ingreso": [
    "New income",
    "Nova receita",
    "Viru oike pyahu",
    "Nouvelle recette"
  ],
  "Nuevo gasto": [
    "New expense",
    "Nova despesa",
    "Viru osẽ pyahu",
    "Nouvelle dépense"
  ],
  "TOTAL INGRESOS": [
    "TOTAL INCOME",
    "TOTAL DE RECEITAS",
    "VIRU OIKÉVA OPAITE",
    "TOTAL DES RECETTES"
  ],
  "TOTAL GASTOS": [
    "TOTAL EXPENSES",
    "TOTAL DE DESPESAS",
    "VIRU OSẼVA OPAITE",
    "TOTAL DES DÉPENSES"
  ],
  "DIFERENCIA": [
    "DIFFERENCE",
    "DIFERENÇA",
    "JOAVY",
    "DIFFÉRENCE"
  ],
  "Ingresos del período": [
    "Period income",
    "Receitas do período",
    "Viru oike ára rehegua",
    "Recettes de la période"
  ],
  "Gastos del período": [
    "Period expenses",
    "Despesas do período",
    "Viru osẽ ára rehegua",
    "Dépenses de la période"
  ],
  "Balance del período": [
    "Period balance",
    "Saldo do período",
    "Saldo ára rehegua",
    "Solde de la période"
  ],
  "Todos los tipos": [
    "All types",
    "Todos os tipos",
    "Opaichagua",
    "Tous les types"
  ],
  "Todas las categorías": [
    "All categories",
    "Todas as categorias",
    "Opaite aty",
    "Toutes les catégories"
  ],
  "Desde": [
    "From",
    "De",
    "Guive",
    "Du"
  ],
  "Hasta": [
    "To",
    "Até",
    "Peve",
    "Au"
  ],
  "Limpiar": [
    "Clear",
    "Limpar",
    "Emopotĩ",
    "Effacer"
  ],
  "Hoy": [
    "Today",
    "Hoje",
    "Ko ára",
    "Aujourd’hui"
  ],
  "Este mes": [
    "This month",
    "Este mês",
    "Ko jasy",
    "Ce mois"
  ],
  "Todo": [
    "All",
    "Tudo",
    "Opaite",
    "Tout"
  ],
  "Todos": [
    "All",
    "Todos",
    "Opavave",
    "Tous"
  ],
  "Recordar tipo y período": [
    "Remember type and period",
    "Lembrar tipo e período",
    "Mandu’a tipo ha ára",
    "Mémoriser le type et la période"
  ],
  "Quitar preferencia": [
    "Remove preference",
    "Remover preferência",
    "Embogue jeguerohory",
    "Supprimer la préférence"
  ],
  "CATEGORÍA": [
    "CATEGORY",
    "CATEGORIA",
    "ATY",
    "CATÉGORIE"
  ],
  "MÉTODO": [
    "METHOD",
    "MÉTODO",
    "TAPE",
    "MODE"
  ],
  "ACCIONES": [
    "ACTIONS",
    "AÇÕES",
    "TEMBIAPO",
    "ACTIONS"
  ],
  "Exportar CSV": [
    "Export CSV",
    "Exportar CSV",
    "Embohasa CSV",
    "Exporter CSV"
  ],
  "Buscar por descripción...": [
    "Search by description...",
    "Buscar por descrição...",
    "Eheka ñemyesakã rupive...",
    "Rechercher par description..."
  ],
  "DOCUMENTOS DEL NEGOCIO": [
    "BUSINESS DOCUMENTS",
    "DOCUMENTOS DO NEGÓCIO",
    "ÑEMUHA KUATIA",
    "DOCUMENTS DE L’ENTREPRISE"
  ],
  "Nueva nota": [
    "New note",
    "Nova nota",
    "Kuatia’i pyahu",
    "Nouvelle note"
  ],
  "Todos los estados": [
    "All statuses",
    "Todos os status",
    "Opaite estado",
    "Tous les statuts"
  ],
  "Pendientes": [
    "Pending",
    "Pendentes",
    "Oha’arõva",
    "En attente"
  ],
  "Pago parcial": [
    "Partial payment",
    "Pagamento parcial",
    "Jehepyme’ẽ michĩ",
    "Paiement partiel"
  ],
  "Pagadas": [
    "Paid",
    "Pagas",
    "Ojehepyme’ẽma",
    "Payées"
  ],
  "N.º NOTA": [
    "NOTE NO.",
    "N.º NOTA",
    "KUATIA’I PAPAPY",
    "N° NOTE"
  ],
  "CLIENTE": [
    "CUSTOMER",
    "CLIENTE",
    "CLIENTE",
    "CLIENT"
  ],
  "TOTAL": [
    "TOTAL",
    "TOTAL",
    "OPAITE",
    "TOTAL"
  ],
  "ESTADO": [
    "STATUS",
    "STATUS",
    "ESTADO",
    "STATUT"
  ],
  "SALDO": [
    "BALANCE",
    "SALDO",
    "SALDO",
    "SOLDE"
  ],
  "TOTAL EMITIDO": [
    "TOTAL ISSUED",
    "TOTAL EMITIDO",
    "OPAITE OSẼVA",
    "TOTAL ÉMIS"
  ],
  "TOTAL COBRADO": [
    "TOTAL RECEIVED",
    "TOTAL RECEBIDO",
    "OPAITE OJEHEPYME’ẼVA",
    "TOTAL ENCAISSÉ"
  ],
  "SALDO PENDIENTE": [
    "OUTSTANDING BALANCE",
    "SALDO PENDENTE",
    "SALDO OHA’ARÕVA",
    "SOLDE RESTANT"
  ],
  "Notas registradas": [
    "Recorded notes",
    "Notas registradas",
    "Kuatia’i ojehaíva",
    "Notes enregistrées"
  ],
  "Pagos recibidos": [
    "Payments received",
    "Pagamentos recebidos",
    "Jehepyme’ẽ oñeme’ẽva",
    "Paiements reçus"
  ],
  "Importe por cobrar": [
    "Amount receivable",
    "Valor a receber",
    "Viru oñeme’ẽva’erã",
    "Montant à recevoir"
  ],
  "CATÁLOGO PARA CLIENTES": [
    "CUSTOMER CATALOG",
    "CATÁLOGO PARA CLIENTES",
    "CLIENTE CATÁLOGO",
    "CATALOGUE CLIENT"
  ],
  "Disponibilidad": [
    "Availability",
    "Disponibilidade",
    "Mba’e oĩva",
    "Disponibilité"
  ],
  "Configurar catálogo": [
    "Configure catalog",
    "Configurar catálogo",
    "Emboheko catálogo",
    "Configurer le catalogue"
  ],
  "Copiar enlace del catálogo": [
    "Copy catalog link",
    "Copiar link do catálogo",
    "Emombarete catálogo joajuha",
    "Copier le lien du catalogue"
  ],
  "CATÁLOGO": [
    "CATALOG",
    "CATÁLOGO",
    "CATÁLOGO",
    "CATALOGUE"
  ],
  "Productos publicados": [
    "Published products",
    "Produtos publicados",
    "Mba’erepy ojehechaukáva",
    "Produits publiés"
  ],
  "DISPONIBLES": [
    "AVAILABLE",
    "DISPONÍVEIS",
    "OĨVA",
    "DISPONIBLES"
  ],
  "AGOTADOS": [
    "OUT OF STOCK",
    "ESGOTADOS",
    "NDAIPÓRIVA",
    "ÉPUISÉS"
  ],
  "En stock": [
    "In stock",
    "Em estoque",
    "Stock oĩ",
    "En stock"
  ],
  "Sin stock": [
    "Out of stock",
    "Sem estoque",
    "Stock ndaipóri",
    "Rupture de stock"
  ],
  "Stock bajo": [
    "Low stock",
    "Estoque baixo",
    "Stock sa’i",
    "Stock faible"
  ],
  "Agregar al catálogo": [
    "Add to catalog",
    "Adicionar ao catálogo",
    "Emoĩ catálogo-pe",
    "Ajouter au catalogue"
  ],
  "Nombre del producto *": [
    "Product name *",
    "Nome do produto *",
    "Mba’erepy réra *",
    "Nom du produit *"
  ],
  "Categoría (opcional)": [
    "Category (optional)",
    "Categoria (opcional)",
    "Aty (opcional)",
    "Catégorie (facultatif)"
  ],
  "Precio (Gs., opcional)": [
    "Price (Gs., optional)",
    "Preço (Gs., opcional)",
    "Hepy (Gs., opcional)",
    "Prix (Gs., facultatif)"
  ],
  "Descripción (opcional)": [
    "Description (optional)",
    "Descrição (opcional)",
    "Ñemyesakã (opcional)",
    "Description (facultatif)"
  ],
  "Fotografía del producto (opcional)": [
    "Product photo (optional)",
    "Foto do produto (opcional)",
    "Mba’erepy ra’anga (opcional)",
    "Photo du produit (facultatif)"
  ],
  "Quitar fotografía actual": [
    "Remove current photo",
    "Remover foto atual",
    "Embogue ta’anga ko’ág̃agua",
    "Supprimer la photo actuelle"
  ],
  "Actualizar stock": [
    "Update stock",
    "Atualizar estoque",
    "Embohekopyahu stock",
    "Mettre à jour le stock"
  ],
  "Guardar producto": [
    "Save product",
    "Salvar produto",
    "Eñongatu mba’erepy",
    "Enregistrer le produit"
  ],
  "Cancelar edición": [
    "Cancel editing",
    "Cancelar edição",
    "Heja ñemoambue",
    "Annuler la modification"
  ],
  "Cómo funciona": [
    "How it works",
    "Como funciona",
    "Mba’éichapa omba’apo",
    "Comment ça marche"
  ],
  "Productos del catálogo": [
    "Catalog products",
    "Produtos do catálogo",
    "Catálogo mba’erepy",
    "Produits du catalogue"
  ],
  "PRODUCTO": [
    "PRODUCT",
    "PRODUTO",
    "MBA’EREPY",
    "PRODUIT"
  ],
  "PRECIO": [
    "PRICE",
    "PREÇO",
    "HEPY",
    "PRIX"
  ],
  "DISPONIBILIDAD": [
    "AVAILABILITY",
    "DISPONIBILIDADE",
    "OĨVA",
    "DISPONIBILITÉ"
  ],
  "Usar datos del último ingreso": [
    "Use last income details",
    "Usar dados da última receita",
    "Eiporu viru oike paha rehegua",
    "Utiliser la dernière recette"
  ],
  "Ingreso": [
    "Income",
    "Receita",
    "Viru oike",
    "Recette"
  ],
  "Gasto": [
    "Expense",
    "Despesa",
    "Viru osẽ",
    "Dépense"
  ],
  "Egreso": [
    "Expense",
    "Saída",
    "Viru osẽ",
    "Sortie"
  ],
  "Descripción": [
    "Description",
    "Descrição",
    "Ñemyesakã",
    "Description"
  ],
  "Categoría": [
    "Category",
    "Categoria",
    "Aty",
    "Catégorie"
  ],
  "Importe (Gs.)": [
    "Amount (Gs.)",
    "Valor (Gs.)",
    "Viru (Gs.)",
    "Montant (Gs.)"
  ],
  "Fecha": [
    "Date",
    "Data",
    "Ára",
    "Date"
  ],
  "Método de pago": [
    "Payment method",
    "Forma de pagamento",
    "Jehepyme’ẽ",
    "Mode de paiement"
  ],
  "Observación (opcional)": [
    "Note (optional)",
    "Observação (opcional)",
    "Jesarekorã (opcional)",
    "Observation (facultatif)"
  ],
  "Guardar movimiento": [
    "Save transaction",
    "Salvar movimentação",
    "Eñongatu viru jeku’e",
    "Enregistrer le mouvement"
  ],
  "Usar último cliente": [
    "Use last customer",
    "Usar último cliente",
    "Eiporu cliente paha",
    "Utiliser le dernier client"
  ],
  "N.º de nota": [
    "Note number",
    "N.º da nota",
    "Kuatia’i papapy",
    "N° de note"
  ],
  "Cliente / Proveedor": [
    "Customer / Supplier",
    "Cliente / Fornecedor",
    "Cliente / Mba’e me’ẽha",
    "Client / Fournisseur"
  ],
  "Total (Gs.)": [
    "Total (Gs.)",
    "Total (Gs.)",
    "Total (Gs.)",
    "Total (Gs.)"
  ],
  "Concepto (opcional)": [
    "Description (optional)",
    "Conceito (opcional)",
    "Ñemyesakã (opcional)",
    "Libellé (facultatif)"
  ],
  "Guardar nota": [
    "Save note",
    "Salvar nota",
    "Eñongatu kuatia’i",
    "Enregistrer la note"
  ],
  "Registrar venta": [
    "Register sale",
    "Registrar venda",
    "Ehai ñemu",
    "Enregistrer une vente"
  ],
  "Agregar otro producto": [
    "Add another product",
    "Adicionar outro produto",
    "Emoĩ ambue mba’erepy",
    "Ajouter un autre produit"
  ],
  "Cliente": [
    "Customer",
    "Cliente",
    "Cliente",
    "Client"
  ],
  "Descuento total (Gs.)": [
    "Total discount (Gs.)",
    "Desconto total (Gs.)",
    "Descuento (Gs.)",
    "Remise totale (Gs.)"
  ],
  "Venta": [
    "Sale",
    "Venda",
    "Ñemu",
    "Vente"
  ],
  "Producto": [
    "Product",
    "Produto",
    "Mba’erepy",
    "Produit"
  ],
  "Cantidad": [
    "Quantity",
    "Quantidade",
    "Mboýpa",
    "Quantité"
  ],
  "Precio unitario": [
    "Unit price",
    "Preço unitário",
    "Hepy peteĩteĩ",
    "Prix unitaire"
  ],
  "Precio": [
    "Price",
    "Preço",
    "Hepy",
    "Prix"
  ],
  "Descuento": [
    "Discount",
    "Desconto",
    "Descuento",
    "Remise"
  ],
  "Total": [
    "Total",
    "Total",
    "Opaite",
    "Total"
  ],
  "Efectivo": [
    "Cash",
    "Dinheiro",
    "Viru efectivo",
    "Espèces"
  ],
  "Transferencia": [
    "Bank transfer",
    "Transferência",
    "Transferencia",
    "Virement"
  ],
  "Tarjeta": [
    "Card",
    "Cartão",
    "Tarjeta",
    "Carte"
  ],
  "Confirmar venta": [
    "Confirm sale",
    "Confirmar venda",
    "Emoneĩ ñemu",
    "Confirmer la vente"
  ],
  "Historial de ventas": [
    "Sales history",
    "Histórico de vendas",
    "Ñemu rembiasakue",
    "Historique des ventes"
  ],
  "Anular": [
    "Void",
    "Anular",
    "Embogue",
    "Annuler"
  ],
  "Imprimir": [
    "Print",
    "Imprimir",
    "Emonguatia",
    "Imprimer"
  ],
  "Convertir en venta": [
    "Convert to sale",
    "Converter em venda",
    "Emoambue ñemúpe",
    "Convertir en vente"
  ],
  "Comisiones por vendedor": [
    "Commissions by salesperson",
    "Comissões por vendedor",
    "Comisión ñemuhára rehegua",
    "Commissions par vendeur"
  ],
  "Mes": [
    "Month",
    "Mês",
    "Jasy",
    "Mois"
  ],
  "Consultar": [
    "View",
    "Consultar",
    "Ehecha",
    "Consulter"
  ],
  "Existencias por sucursal": [
    "Stock by branch",
    "Estoque por filial",
    "Stock ñemuha rendápe",
    "Stock par succursale"
  ],
  "Actualizar": [
    "Refresh",
    "Atualizar",
    "Embohekopyahu",
    "Actualiser"
  ],
  "Buscar producto": [
    "Search product",
    "Buscar produto",
    "Eheka mba’erepy",
    "Rechercher un produit"
  ],
  "Registrar movimiento de stock": [
    "Register stock movement",
    "Registrar movimentação de estoque",
    "Ehai stock jeku’e",
    "Enregistrer un mouvement de stock"
  ],
  "Tipo": [
    "Type",
    "Tipo",
    "Tipo",
    "Type"
  ],
  "Entrada": [
    "Stock in",
    "Entrada",
    "Jeike",
    "Entrée"
  ],
  "Salida": [
    "Stock out",
    "Saída",
    "Ñesẽ",
    "Sortie"
  ],
  "Pérdida de inventario": [
    "Inventory loss",
    "Perda de estoque",
    "Stock okañýva",
    "Perte de stock"
  ],
  "Ajuste (nuevo stock)": [
    "Adjustment (new stock)",
    "Ajuste (novo estoque)",
    "Stock ñemoambue",
    "Ajustement (nouveau stock)"
  ],
  "Costo unitario": [
    "Unit cost",
    "Custo unitário",
    "Hepy peteĩteĩ",
    "Coût unitaire"
  ],
  "Referencia": [
    "Reference",
    "Referência",
    "Referencia",
    "Référence"
  ],
  "Registrar movimiento": [
    "Register transaction",
    "Registrar movimentação",
    "Ehai viru jeku’e",
    "Enregistrer le mouvement"
  ],
  "Historial de inventario": [
    "Inventory history",
    "Histórico de estoque",
    "Stock rembiasakue",
    "Historique du stock"
  ],
  "CANTIDAD": [
    "QUANTITY",
    "QUANTIDADE",
    "MBOÝPA",
    "QUANTITÉ"
  ],
  "COSTO": [
    "COST",
    "CUSTO",
    "HEPY",
    "COÛT"
  ],
  "REFERENCIA": [
    "REFERENCE",
    "REFERÊNCIA",
    "REFERENCIA",
    "RÉFÉRENCE"
  ],
  "Abrir caja": [
    "Open cash register",
    "Abrir caixa",
    "Eipe’a káha",
    "Ouvrir la caisse"
  ],
  "Cerrar caja": [
    "Close cash register",
    "Fechar caixa",
    "Emboty káha",
    "Fermer la caisse"
  ],
  "Apertura de caja para pedidos": [
    "Cash opening for orders",
    "Abertura de caixa para pedidos",
    "Káha jepe’a jerurerã",
    "Ouverture de caisse pour les commandes"
  ],
  "Modo de apertura": [
    "Opening mode",
    "Modo de abertura",
    "Jepe’a reko",
    "Mode d’ouverture"
  ],
  "Automática al primer movimiento de efectivo": [
    "Automatic on the first cash transaction",
    "Automática no primeiro movimento em dinheiro",
    "Automático viru jeku’e tenondeguápe",
    "Automatique au premier mouvement d’espèces"
  ],
  "Manual obligatoria": [
    "Manual opening required",
    "Abertura manual obrigatória",
    "Jepe’a manual tekotevẽva",
    "Ouverture manuelle obligatoire"
  ],
  "Guardar configuración": [
    "Save settings",
    "Salvar configurações",
    "Eñongatu ñemboheko",
    "Enregistrer les paramètres"
  ],
  "Caja abierta automáticamente": [
    "Cash register opened automatically",
    "Caixa aberta automaticamente",
    "Káha ojepe’áva automático",
    "Caisse ouverte automatiquement"
  ],
  "Fondo inicial real": [
    "Actual opening float",
    "Fundo inicial real",
    "Viru ñepyrũgua",
    "Fonds de caisse réel"
  ],
  "Corregir fondo inicial": [
    "Correct opening float",
    "Corrigir fundo inicial",
    "Emyatyrõ viru ñepyrũgua",
    "Corriger le fonds initial"
  ],
  "Registrar movimiento de caja": [
    "Register cash transaction",
    "Registrar movimentação de caixa",
    "Ehai káha jeku’e",
    "Enregistrer un mouvement de caisse"
  ],
  "Importe": [
    "Amount",
    "Valor",
    "Viru",
    "Montant"
  ],
  "Gastos de esta sucursal": [
    "Branch expenses",
    "Despesas desta filial",
    "Viru osẽ ko ñemuha rendápe",
    "Dépenses de cette succursale"
  ],
  "FECHA CONTABLE": [
    "ACCOUNTING DATE",
    "DATA CONTÁBIL",
    "ÁRA CONTABLE",
    "DATE COMPTABLE"
  ],
  "CONCEPTO": [
    "DESCRIPTION",
    "CONCEITO",
    "ÑEMYESAKÃ",
    "LIBELLÉ"
  ],
  "PAGO": [
    "PAYMENT",
    "PAGAMENTO",
    "JEHEPYME’Ẽ",
    "PAIEMENT"
  ],
  "EFECTIVO": [
    "CASH",
    "DINHEIRO",
    "VIRU EFECTIVO",
    "ESPÈCES"
  ],
  "Historial de caja": [
    "Cash history",
    "Histórico de caixa",
    "Káha rembiasakue",
    "Historique de caisse"
  ],
  "Movimientos de caja": [
    "Cash transactions",
    "Movimentações de caixa",
    "Káha jeku’e",
    "Mouvements de caisse"
  ],
  "Cerrar": [
    "Close",
    "Fechar",
    "Emboty",
    "Fermer"
  ],
  "Guardar": [
    "Save",
    "Salvar",
    "Eñongatu",
    "Enregistrer"
  ],
  "Aceptar": [
    "OK",
    "Aceitar",
    "Emoneĩ",
    "Accepter"
  ],
  "Reintentar": [
    "Retry",
    "Tentar novamente",
    "Eha’ã jey",
    "Réessayer"
  ],
  "Editar": [
    "Edit",
    "Editar",
    "Emoambue",
    "Modifier"
  ],
  "Eliminar": [
    "Delete",
    "Excluir",
    "Embogue",
    "Supprimer"
  ],
  "Activo": [
    "Active",
    "Ativo",
    "Oĩva",
    "Actif"
  ],
  "Inactivo": [
    "Inactive",
    "Inativo",
    "Ndoikóiva",
    "Inactif"
  ]
});
 Object.assign(uiWords,{
  "Consultá tus movimientos generales. Los gastos y ventas por sucursal se consultan desde Gestión operativa.": [
    "View general transactions. Branch expenses and sales are available in Operations.",
    "Consulte suas movimentações gerais. Despesas e vendas por filial estão em Gestão operacional.",
    "Ehecha viru jeku’e. Ñemuha renda ñemu ha gasto oĩ Gestión operativa-pe.",
    "Consultez les mouvements généraux. Les dépenses et ventes par succursale sont dans Gestion opérationnelle."
  ],
  "Consultá los movimientos generales. Para registrar gastos por sucursal, usá Nuevo gasto.": [
    "View general transactions. Use New expense to register branch expenses.",
    "Consulte movimentações gerais. Use Nova despesa para registrar despesas por filial.",
    "Ehecha viru jeku’e. Eiporu Nuevo gasto ehai hag̃ua gasto ñemuha rendápe.",
    "Consultez les mouvements généraux. Utilisez Nouvelle dépense pour enregistrer les dépenses par succursale."
  ],
  "Registrá y consultá las notas emitidas a tus clientes.": [
    "Record and view notes issued to customers.",
    "Registre e consulte notas emitidas aos clientes.",
    "Ehai ha ehecha kuatia’i cliente-pe oñeme’ẽva.",
    "Enregistrez et consultez les notes émises à vos clients."
  ],
  "Indicá qué productos ofrecés en tu catálogo. Las cantidades reales se gestionan en Inventario.": [
    "Choose which products your catalog offers. Actual quantities are managed in Inventory.",
    "Indique os produtos oferecidos no catálogo. Quantidades reais são gerenciadas em Estoque.",
    "Ehechauka mba’erepy catálogo-pe. Stock-pe oñangareko mboýpa oĩ.",
    "Indiquez les produits proposés. Les quantités réelles sont gérées dans Stock."
  ],
  "Cantidades reales según los movimientos registrados. Disponibilidad comercial no equivale a existencias.": [
    "Actual quantities based on recorded transactions. Commercial availability is not the same as inventory.",
    "Quantidades reais conforme movimentações registradas. Disponibilidade comercial não equivale a estoque.",
    "Stock añetegua ojehaíva rupive. Disponibilidad comercial ha stock ndaha’éi peteĩcha.",
    "Quantités réelles selon les mouvements enregistrés. La disponibilité commerciale n’est pas le stock."
  ],
  "Los pedidos y las transferencias no abren caja de efectivo. Una caja pendiente de un día anterior debe cerrarse antes de nuevos cobros.": [
    "Orders and bank transfers do not open a cash register. A register left open from a previous day must be closed before new payments.",
    "Pedidos e transferências não abrem caixa de dinheiro. Um caixa pendente de dia anterior deve ser fechado antes de novos recebimentos.",
    "Jerure ha transferencia ndoipe’ái káha efectivo. Káha ára ohasávagui oñembotyva’erã cobro pyahu mboyve.",
    "Les commandes et virements n’ouvrent pas la caisse d’espèces. Une caisse d’un jour précédent doit être fermée avant tout nouvel encaissement."
  ],
  "Resumen de movimientos generales; no certifica efectivo disponible ni cierra una caja. Para conciliar efectivo real, usá Caja por sucursal si está habilitada.": [
    "Summary of general transactions; it does not certify cash on hand or close the register. Use branch cash register to reconcile actual cash if enabled.",
    "Resumo de movimentações gerais; não certifica dinheiro disponível nem fecha caixa. Para conciliar dinheiro real, use Caixa por filial, se habilitado.",
    "Viru jeku’e mombyky; nomoneĩri viru añetegua ha nombotýi káha. Eiporu káha ñemuha rendápe.",
    "Résumé des mouvements généraux ; ne certifie pas les espèces disponibles et ne ferme pas la caisse. Utilisez la caisse par succursale si elle est activée."
  ],
  "El ajuste queda auditado y no se cuenta como ingreso.": [
    "The adjustment is audited and is not counted as income.",
    "O ajuste é auditado e não conta como receita.",
    "Ñemoambue ojehechajey ha ndojekuaái viru oike ramo.",
    "L’ajustement est audité et n’est pas compté comme recette."
  ],
  "Cantidad disponible · Sucursal principal": [
    "Available quantity · Main branch",
    "Quantidade disponível · Filial principal",
    "Mboýpa oĩ · Ñemuha tenondegua",
    "Quantité disponible · Succursale principale"
  ],
  "Buscar por número de nota o cliente...": [
    "Search by note number or customer...",
    "Buscar por número da nota ou cliente...",
    "Eheka kuatia’i papapy térã cliente...",
    "Rechercher par numéro de note ou client..."
  ]
});
 const langIndex={en:0,pt:1,gn:2,fr:3};
 const tr=(s)=>uiWords[s]?.[langIndex[uiLang]]||s;
 const originalText=new WeakMap(),originalAttrs=new WeakMap();
 function translateSurface(root,accept=()=>true){
  if(!root)return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
  while(node=walker.nextNode()){
   if(!accept(node)||node.parentElement?.closest('script,style,textarea,[data-ms-language],#authError,#topUserName,#msBuildStatus,#msExperienceLevelHint,#msWorkModeHint'))continue;
   const current=node.nodeValue,old=originalText.get(node),key=old&&current===old.last?old.key:current.trim();
   if(!Object.hasOwn(uiWords,key))continue;
   const next=current.replace(current.trim(),tr(key));originalText.set(node,{key,last:next});if(current!==next)node.nodeValue=next;
  }
  for(const el of [root,...root.querySelectorAll('[placeholder],[aria-label],[title]')]){
   if(!accept(el)||el.closest('[data-ms-language]'))continue;
   for(const attr of ['placeholder','aria-label','title']){
    const current=el.getAttribute(attr);if(!current)continue;
    const saved=originalAttrs.get(el)||{},old=saved[attr],key=old&&current===old.last?old.key:current;
    if(!Object.hasOwn(uiWords,key))continue;
    const next=tr(key);saved[attr]={key,last:next};originalAttrs.set(el,saved);if(current!==next)el.setAttribute(attr,next);
   }
  }
 }

 // Operational labels only; values and record cells are deliberately excluded.
 const operationAreas=['#page-dashboard','#page-movimientos','#page-notas','#page-productos','#movementModal','#invoiceModal','#erpContent'];
 const operationLabels='h1,h2,h3,h4,h5,label,summary,thead th,.eyebrow,.page-subtitle,.summary-tag,.summary-label,.summary-foot,.panel-heading p,.chart-legend,.empty-state,.invoice-summary-card small,.invoice-summary-card span,.modal-kicker,.ms-inventory-summary small,.ms-stock-badge,.ms-daily-head h3,#dashboardGreeting,#msOnboardingHint,#msExperienceDailyDescription,.ms-daily-action strong,.panel.settings-card > p.text-muted,.panel.settings-card form p.small.text-muted,#msCommercialClose > p.small,button:not([data-id]):not([data-product-id]):not([data-module-key]),[aria-label],[placeholder]';
 const dataCells='tbody, [data-stock-product] strong,[data-stock-product] small,[data-product-id], [data-client-id], [data-customer-id], #readinessBusinessTitle, #topUserName, [contenteditable], textarea, script,style';
 const fixedOptions='#movementTypeFilter option,#movementCategoryFilter option[value="all"],#msInvoiceStatusFilter option,#msCommercialPeriod option,select[name="movementType"] option[value],select[name="automatic"] option[value],select[name="paymentMethod"] option[value]';
 function operationNode(node,root){
  const el=node.nodeType===3?node.parentElement:node;if(!el||!root.contains(el))return false;
  if(el.closest(dataCells))return false;
  if(el.closest('option'))return el.matches(fixedOptions)&&el.hasAttribute('value');
  if(el.closest('select, input'))return node.nodeType!==3&&el.matches('[placeholder],[aria-label]');
  // The inventory rows contain real product names, only their explicit status badge is translatable.
  if(el.closest('[data-stock-product]')&&!el.closest('.ms-stock-badge'))return false;
  // No dynamic record names or payment text from history rows.
  if(root.id==='erpContent'){
   if(el.closest('[data-pos-product],[data-pos-category],[data-product-option],.ms-pos-product,.erp-sale-item'))return false;
   const b=el.closest('button');if(b&&!b.matches('[type="submit"],[data-erp-add-row],[data-erp-refresh-inventory],[data-shift-action],[data-erp-tab],[data-erp-cancel-sale],[data-ms-print-sale],#erpExportCsv,#erpPrintReport'))return false;
   const h=el.closest('h1,h2,h3,h4,h5');if(h&&!h.closest('.panel.settings-card,.ms-inventory-summary,.panel-heading'))return false;
  }
  return !!el.closest(operationLabels);
 }
 function localizeOperations(){
  if(uiLang==='es'&&!operationsLocalized)return;
  operationsLocalized=uiLang!=='es';
  for(const selector of operationAreas){const root=$(selector);if(!root)continue;translateSurface(root,node=>operationNode(node,root));}
 }
 let operationsLocalized=false,operationsQueued=false;
 function queueOperations(){if(operationsQueued||uiLang==='es'&&!operationsLocalized)return;operationsQueued=true;requestAnimationFrame(()=>{operationsQueued=false;localizeOperations();});}
 function installOperationLanguage(){
  const roots=operationAreas.map(selector=>$(selector)).filter(Boolean);
  // Modules are mounted dynamically under the licensed content; watch that container instead of observing the whole application.
  const erpMount=$('#licensedModuleContent');if(erpMount)roots.push(erpMount);
  for(const root of new Set(roots))new MutationObserver(queueOperations).observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['placeholder','aria-label']});
  for(const event of ['panaderia:authenticated','panaderia:pagenavigate','mattsystem:erp-module-changed','mattsystem:language-changed'])window.addEventListener(event,queueOperations);
  localizeOperations();
 }
 function applyLanguage(){
  document.documentElement.lang=uiLang==='es'?'es-PY':uiLang;
  for(const s of $$('[data-ms-language]')){s.value=uiLang;s.setAttribute('aria-label',tr('Idioma'));}
  translateSurface($('#authGate'));translateSurface($('#accountMenuPanel'));translateSurface($('#accountMenuToggle'));localizeOperations();
 }
 function languageSelect(kind){
  const select=document.createElement('select');select.dataset.msLanguage=kind;select.setAttribute('aria-label',tr('Idioma'));
  for(const [key,label] of Object.entries(languages)){const opt=document.createElement('option');opt.value=key;opt.textContent=label;opt.lang=key;select.append(opt);}
  select.value=uiLang;select.addEventListener('change',()=>{if(!Object.hasOwn(languages,select.value))return;uiLang=select.value;try{localStorage.setItem(langKey,uiLang)}catch(_){}applyLanguage();window.dispatchEvent(new Event('mattsystem:language-changed'));});
  return select;
 }
 function installAccountLanguage(){
  const panel=$('#accountMenuPanel');if(!panel||panel.querySelector('[data-ms-language]'))return;
  const row=document.createElement('label');row.className='mattsystem-appearance ms-account-language';const label=document.createElement('span');label.textContent='Idioma';row.append(label,languageSelect('account'));
  const appearance=panel.querySelector('.mattsystem-appearance');if(appearance)appearance.before(row);else panel.append(row);applyLanguage();
 }

 /* Branded access screen only. The portal theme, authentication, and session handlers stay unchanged. */
 function polishAccess(){
  const gate=$('#authGate'),card=gate?.querySelector('.auth-card'),access=gate?.querySelector('#authContent');
  if(!card||!access||gate.dataset.msLoginLayout)return;
  gate.dataset.msLoginLayout='v1';
  const loginStyle=document.createElement('style');loginStyle.id='ms-v1-login-reference';
  loginStyle.textContent=`
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){--login-bg:#0c1230;--login-panel:#101a40;--login-surface:#162047;--login-ink:#e3eaff;--login-muted:#aebcdc;--login-edge:#30447d;--login-accent:#79d2f7;--login-focus:#70caff;display:grid!important;grid-template-columns:minmax(0,47fr) minmax(0,53fr)!important;grid-template-rows:minmax(min-content,1fr)!important;place-items:stretch!important;padding:0!important;background:var(--login-bg)!important;height:100dvh!important;overflow-y:auto!important;overflow-x:hidden!important;scrollbar-gutter:auto!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light]:not(.auth-gate-hidden){--login-bg:#f5f7fd;--login-surface:#fff;--login-ink:#202843;--login-muted:#52617e;--login-edge:#bac7e2;--login-accent:#135d8c;--login-focus:#5443b3}
 html.auth-locked:has(#authGate[data-ms-login-layout]:not(.auth-gate-hidden)),html.auth-locked body:has(#authGate[data-ms-login-layout]:not(.auth-gate-hidden)){background:#0c1230!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro{background:var(--login-panel)!important;padding:clamp(28px,4vw,52px)!important;min-width:0}
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro h2{font-size:clamp(30px,2.7vw,39px)!important;font-weight:750!important;line-height:1.16;margin:0 0 14px!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro>p{font-size:15px!important;line-height:1.6!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-features span{font-size:14px!important;min-height:44px;gap:10px}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps li{padding-block:13px}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps li::marker{content:''}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps strong{font-size:14px!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps small{font-size:13px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{--access-bg:var(--login-bg);--access-text:var(--login-ink);--access-muted:var(--login-muted);--access-accent:var(--login-accent);--access-field:var(--login-surface);--access-soft:var(--login-surface);--access-border:var(--login-edge);--access-focus:var(--login-focus);display:grid!important;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto;align-items:start!important;align-content:stretch!important;justify-items:stretch!important;gap:20px!important;min-height:100%!important;max-width:none!important;width:100%!important;padding:28px clamp(28px,3.8vw,52px) 22px!important;background:var(--login-bg)!important;color:var(--login-ink)!important;box-shadow:none!important;border:0!important;border-radius:0!important;margin:0!important}
 #authGate#authGate[data-ms-login-layout] .auth-card>*{max-width:none!important;width:100%;margin:0!important}
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{align-self:center;justify-self:center;max-width:400px!important;width:100%;min-width:0;padding-block:15px}
 #authGate#authGate[data-ms-login-layout] .ms-login-header{display:flex;align-items:center;justify-content:flex-end;gap:12px;min-width:0}
 #authGate#authGate[data-ms-login-layout] .auth-card .auth-brand{display:none!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .mattsystem-appearance{justify-self:end;display:flex!important;align-items:center;gap:9px;background:transparent!important;border:0!important;padding:0!important;max-width:100%!important;width:max-content!important;color:var(--login-muted)!important}
 #authGate#authGate[data-ms-login-layout] .mattsystem-appearance select{background:var(--login-surface)!important;border:1px solid var(--login-edge)!important;color:var(--login-ink)!important;width:116px!important;max-width:100%!important;min-height:44px!important;font-size:14px!important;border-radius:10px!important;color-scheme:dark}
 #authGate[data-ms-login-palette=light] .mattsystem-appearance select{color-scheme:light}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-heading h1{color:var(--login-ink)!important;font-size:clamp(29px,3vw,36px)!important;font-weight:750!important;line-height:1.18;letter-spacing:-.5px;margin:8px 0 7px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-heading>span{color:var(--login-accent)!important;font-size:12px!important;letter-spacing:1.5px}
 #authGate#authGate[data-ms-login-layout] .auth-heading>span::before{display:none!important;content:none!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card :is(.auth-heading p,.auth-footnote,.auth-commercial-link,.auth-legal-links){color:var(--login-muted)!important;font-size:14px!important;line-height:1.5}
 #authGate#authGate[data-ms-login-layout] .auth-heading p{margin:0 0 22px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form{display:grid!important;gap:7px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form label{color:var(--login-ink)!important;font-size:14px!important;font-weight:650!important;margin:5px 0 0!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input{background-color:var(--login-surface)!important;color:var(--login-ink)!important;border:1px solid var(--login-edge)!important;border-radius:12px!important;min-height:50px!important;font-size:16px!important;box-shadow:none!important;max-width:100%;width:100%;padding:12px 14px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input::placeholder{color:var(--login-muted)!important;opacity:.88;font-size:14px!important}
 #authGate#authGate[data-ms-login-layout] .auth-form #authEmail{margin-bottom:5px}
 #authGate#authGate[data-ms-login-layout] .auth-password-field{position:relative;min-width:0}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-password-field input{padding-right:52px!important}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card :is(a,#loginForgotAccess,.auth-password-toggle,.auth-legal-links button){color:var(--login-accent)!important}
 #authGate#authGate[data-ms-login-layout] .auth-password-toggle{width:44px!important;height:44px!important;min-height:44px;background:transparent!important;border:0!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-forgot{justify-self:stretch;text-align:right;margin:0!important}
 #authGate#authGate[data-ms-login-layout] #loginForgotAccess{padding:7px 0!important;min-height:44px;font-size:14px!important;white-space:normal;background:transparent!important;border:0!important;box-shadow:none!important}
 #authGate#authGate[data-ms-login-layout] #forgotAccessHelp:not([hidden]){text-align:left;padding:12px!important;border:1px solid var(--login-edge)!important;border-radius:10px;background:var(--login-surface)!important;color:var(--login-ink)!important;font-size:13px!important;line-height:1.55}
 #authGate#authGate[data-ms-login-layout] :is(.ms-login-caps,#forgotAccessHelp)[hidden]{display:none!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-caps:not([hidden]){font-size:13px;line-height:1.3;color:#f4c86b;margin:0}
 #authGate[data-ms-login-palette=light] .ms-login-caps:not([hidden]){color:#79500b}
 #authGate#authGate[data-ms-login-layout] .auth-submit{min-height:52px!important;font-size:16px!important;border:0!important;border-radius:12px!important;margin-top:5px!important;justify-content:center!important}
 #authGate#authGate[data-ms-login-layout] .auth-submit:not(:disabled){background:linear-gradient(100deg,#3057e6,#087bab)!important;color:#fff!important}
 #authGate#authGate[data-ms-login-layout] .auth-support-actions{position:relative;display:grid!important;gap:0!important;margin:24px 0 0!important;padding-top:24px}
 #authGate#authGate[data-ms-login-layout] .auth-support-actions::before{content:'o';position:absolute;top:-8px;left:0;right:0;display:block;text-align:center;padding:0 11px;color:var(--login-muted);font-size:12px;background:linear-gradient(var(--login-edge),var(--login-edge)) left center/46% 1px no-repeat,linear-gradient(var(--login-edge),var(--login-edge)) right center/46% 1px no-repeat}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] #loginActivateLicense{min-height:48px!important;display:grid!important;place-items:center!important;border:1px solid var(--login-edge)!important;color:var(--login-ink)!important;background:transparent!important;border-radius:12px!important;font-size:15px!important;font-weight:650!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link{margin:12px 0 0!important;text-align:center;font-size:13px!important}
 #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-footnote{margin:10px 0 0!important;text-align:center;font-size:12px!important}
 #authGate#authGate[data-ms-login-layout] .auth-legal-links{display:flex!important;justify-content:space-between!important;align-items:center;flex-wrap:wrap;gap:10px 14px!important;padding:0!important;border:0!important;font-size:12px!important}
 #authGate#authGate[data-ms-login-layout] .auth-legal-links .ms-login-copyright{font-size:12px;color:var(--login-muted);margin-right:auto}
 #authGate#authGate[data-ms-login-layout] .auth-legal-links :is(a,button){font-size:12px!important}
 #authGate#authGate[data-ms-login-layout] :is(input,button,select,a):focus-visible{outline:2px solid var(--login-focus)!important;outline-offset:2px}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(min-content,1fr)!important}
  #authGate#authGate[data-ms-login-layout] .ms-v1-intro{display:none!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{display:flex!important;flex-direction:column;align-items:center!important;justify-content:flex-start!important;gap:12px!important;padding:max(20px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left))!important}
  /* Mobile-specific brand remains available even if the browser scrolls to the email field. */
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{position:sticky;top:0;z-index:3;display:flex!important;justify-content:space-between;align-items:center;gap:10px;max-width:400px!important;width:100%;padding:8px 0;background:var(--login-bg)}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card .auth-brand.auth-brand{display:flex!important;flex:1 1 auto;min-width:0;max-width:none!important;width:auto!important;padding:0!important;margin:0!important;border:0!important;align-items:center;gap:9px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand .auth-brand-icon{display:grid!important;place-items:center;width:38px!important;height:38px!important;flex:0 0 38px!important;background:var(--login-surface)!important;border:1px solid var(--login-edge)!important;border-radius:10px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand img{display:block!important;max-width:100%;width:34px!important;height:34px!important;object-fit:contain}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand strong{color:var(--login-ink)!important;font-size:15px!important;letter-spacing:.2px!important;line-height:1.15!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand small{color:var(--login-muted)!important;font-size:9px!important;letter-spacing:.8px!important;line-height:1.2!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .mattsystem-appearance{flex:0 0 auto;align-self:center;gap:5px!important}
  #authGate#authGate[data-ms-login-layout] .mattsystem-appearance span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
  #authGate#authGate[data-ms-login-layout] .mattsystem-appearance select{width:106px!important;min-height:44px!important;font-size:13px!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-main{margin:0 auto!important;padding:4px 0!important}
  #authGate#authGate[data-ms-login-layout] .auth-heading p{margin-bottom:16px!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions{margin-top:18px!important;padding-top:18px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links{margin-top:auto!important;justify-content:center!important;max-width:400px!important;gap:6px 12px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links .ms-login-copyright{flex:1 1 100%;text-align:center;margin:0!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links :is(a,button){padding:6px 0!important;margin:0!important;min-height:0!important}
  #authGate#authGate[data-ms-login-layout] #loginForm :is(input,button){scroll-margin-top:75px}
 }

 /* MATTSYSTEM premium access palette — decorative layers only, no new assets or requests. */
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){
  --login-glass:#121b3cdb;--login-glass-border:#7980bd54;--login-gold:#e1b966;--login-field:#19254b;--login-glow:rgba(96,71,204,.33);--login-blue-glow:rgba(13,126,181,.23);--login-grid:rgba(131,154,224,.045);--login-shadow:rgba(3,7,27,.45)
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout][data-ms-login-palette=light]:not(.auth-gate-hidden){
  --login-glass:#ffffffd9;--login-glass-border:#b8c5e7;--login-gold:#875811;--login-field:#f7f9ff;--login-glow:rgba(112,83,218,.15);--login-blue-glow:rgba(62,148,208,.14);--login-grid:rgba(79,88,167,.055);--login-shadow:rgba(48,64,119,.13)
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{
  background-color:var(--login-bg)!important;
  background-image:radial-gradient(ellipse at 100% 0%,var(--login-glow) 0%,transparent 49%),radial-gradient(ellipse at 0% 87%,var(--login-blue-glow) 0%,transparent 56%),linear-gradient(130deg,transparent 0%,rgba(110,103,220,.05) 56%,transparent 100%),repeating-linear-gradient(135deg,transparent 0px,transparent 39px,var(--login-grid) 40px,var(--login-grid) 41px,transparent 42px,transparent 81px)!important;
  background-attachment:scroll!important
 }
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro{
  position:relative;isolation:isolate;overflow:hidden;
  background-color:#101a40!important;
  background-image:radial-gradient(ellipse at 0% 0%,rgba(82,64,182,.32),transparent 55%),radial-gradient(ellipse at 95% 95%,rgba(17,119,158,.21),transparent 57%),repeating-linear-gradient(135deg,transparent 0px,transparent 47px,rgba(149,164,237,.04) 48px,transparent 49px,transparent 96px)!important;
  border-right:1px solid #56639570!important
 }
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro::before{
  content:'';position:absolute;width:480px;height:480px;bottom:-310px;right:-220px;border:1px solid #c3ad7060;border-radius:50%;
  box-shadow:0 0 0 38px #8f96d210,0 0 0 82px #8f96d20c,0 0 0 130px #8f96d208;z-index:-1;pointer-events:none
 }
 #authGate#authGate[data-ms-login-layout] .ms-v1-intro header img{box-shadow:0 6px 24px rgba(4,10,37,.4),0 0 18px rgba(70,137,227,.16);border-color:#7583ce80!important}
 #authGate#authGate[data-ms-login-layout] .ms-v1-features span{background:linear-gradient(135deg,#25315ba1,#131e40bd)!important;border-color:#6271a449!important;box-shadow:0 2px 5px #070c201e}
 #authGate#authGate[data-ms-login-layout] .ms-v1-steps{background:linear-gradient(150deg,#26356085,#172341d6)!important;border-color:#7b83b55c!important;box-shadow:0 14px 32px rgba(5,13,43,.23)}
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{
  position:relative;isolation:isolate;box-sizing:border-box;max-width:448px!important;
  border:1px solid var(--login-glass-border)!important;border-radius:22px!important;
  background:linear-gradient(145deg,var(--login-glass),var(--login-glass))!important;
  box-shadow:0 20px 48px var(--login-shadow),inset 0 1px rgba(196,198,255,.08)!important;padding:26px 24px 21px!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main::before{
  content:'';position:absolute;top:0;left:24px;right:24px;height:2px;border-radius:0 0 8px 8px;background:linear-gradient(90deg,transparent,var(--login-gold) 50%,transparent);pointer-events:none
 }
 #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main::after{
  content:'';position:absolute;width:90px;height:90px;right:12px;top:11px;background:radial-gradient(circle,rgba(148,125,255,.13),transparent 70%);z-index:-1;pointer-events:none
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-heading>span{color:var(--login-gold)!important;letter-spacing:1.7px}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input{
  background-color:var(--login-field)!important;border-color:var(--login-glass-border)!important;box-shadow:inset 0 2px 4px rgba(3,10,34,.09)!important;
 }
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .auth-form input:focus{
  border-color:var(--login-accent)!important;box-shadow:0 0 0 3px rgba(104,121,219,.17)!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-submit:not(:disabled){
  background:linear-gradient(105deg,#5142c3 0%,#3157d5 48%,#0873a4 100%)!important;
  border:1px solid rgba(168,180,255,.27)!important;box-shadow:0 8px 19px rgba(29,77,183,.35)!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-submit:not(:disabled):hover{filter:brightness(1.08)}
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] #loginActivateLicense{
  background:linear-gradient(100deg,rgba(128,108,222,.10),transparent)!important;
  border-color:var(--login-glass-border)!important;text-decoration:none!important
 }
 #authGate#authGate[data-ms-login-layout] .auth-legal-links{color:var(--login-muted)!important}
 #authGate#authGate[data-ms-login-layout] .auth-brand-icon{box-shadow:0 6px 18px rgba(4,9,30,.24),inset 0 1px rgba(225,185,102,.15)}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card{gap:14px!important;padding-inline:max(12px,env(safe-area-inset-left)) max(12px,env(safe-area-inset-right))!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{
   background:linear-gradient(100deg,var(--login-bg),var(--login-field))!important;box-sizing:border-box;border:1px solid var(--login-glass-border);border-radius:14px;padding:8px 10px!important;box-shadow:0 4px 16px var(--login-shadow)
  }
  #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{padding:20px 16px 17px!important;border-radius:18px!important}
  #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main::before{left:20px;right:20px}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link{margin-top:13px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links{padding-inline:7px!important}
 }
 @media(max-width:350px){
  #authGate#authGate[data-ms-login-layout] .auth-card .ms-login-main{padding-inline:13px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand strong{font-size:14px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand small{font-size:8px!important}
  #authGate#authGate[data-ms-login-layout] .mattsystem-appearance select{width:92px!important}
 }

 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card .mattsystem-appearance{margin:0!important}
 /* Compact language name next to the appearance icon. */
 #authGate#authGate[data-ms-login-layout] .ms-login-header select[data-ms-language]{width:auto!important;max-width:105px;min-width:0;flex:0 0 auto;min-height:44px!important;padding:4px 6px!important;border:1px solid var(--login-glass-border)!important;border-radius:10px;background:var(--login-field)!important;color:var(--login-ink)!important;font-size:13px!important}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{gap:5px!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-header select[data-ms-language]{max-width:96px;font-size:12px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand strong{font-size:14px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand small{font-size:8px!important;letter-spacing:.2px!important}
 }
 @media(max-width:350px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-card.auth-card .auth-brand.auth-brand{gap:4px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand .auth-brand-icon{width:30px!important;height:30px!important;flex-basis:30px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand img{width:28px!important;height:28px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .auth-brand small{display:none!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-header select[data-ms-language]{max-width:89px}
 }
 /* Compact, single-viewport sign-in. Overflow remains available for keyboards, zoom and expanded help. */
 html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:not(.auth-gate-hidden){position:fixed!important;inset:0!important;width:100%!important;height:100dvh!important;overscroll-behavior-y:contain}
 #authGate#authGate[data-ms-login-layout] .ms-login-theme-toggle{display:grid!important;place-items:center;flex:none;width:44px;height:44px;min-height:44px;padding:0!important;margin:0!important;border-radius:12px;border:1px solid var(--login-glass-border)!important;background:var(--login-field)!important;color:var(--login-gold)!important;cursor:pointer;box-shadow:0 2px 8px var(--login-shadow)}
 #authGate#authGate[data-ms-login-layout] .ms-login-theme-toggle svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
 @media(max-width:840px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card.auth-card{gap:8px!important;padding:max(8px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))!important;justify-content:safe center!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .ms-login-header.ms-login-header{flex:none;padding:4px 8px!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .ms-login-main{flex:none;padding:14px 16px 12px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-heading h1{font-size:27px!important;margin:4px 0 3px!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-heading p{margin:0 0 8px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-form{gap:3px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-form label{margin:2px 0 0!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .auth-form input{min-height:44px!important;padding-block:8px!important}
  #authGate#authGate[data-ms-login-layout] .auth-form #authEmail{margin-bottom:2px}
  #authGate#authGate[data-ms-login-layout] #loginForgotAccess{min-height:44px;padding:4px 0!important}
  #authGate#authGate[data-ms-login-layout] .auth-submit{min-height:46px!important;margin-top:0!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions{margin-top:12px!important;padding-top:12px!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] #loginActivateLicense{min-height:44px!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link{margin:4px 0 0!important}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-commercial-link a{display:inline-flex;align-items:center;min-height:44px}
  #authGate#authGate[data-ms-login-layout] .ms-login-main .auth-footnote{margin:0!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-legal-links{flex:none;margin-top:0!important;gap:0 10px!important;justify-content:center!important;padding:0!important;line-height:1.2!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links :is(a,button){padding:5px 0!important;min-height:28px!important}
 }
 @media(max-width:840px) and (max-height:720px){
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-heading>span{display:none!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-heading p{display:none!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card .ms-login-main{padding:11px 14px 8px!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions{margin-top:6px!important;padding-top:0!important}
  #authGate#authGate[data-ms-login-layout] .auth-support-actions::before{display:none!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .ms-login-main .auth-commercial-link{margin:0!important}
  #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-legal-links :is(a,button){min-height:24px!important;padding:3px 0!important}
 }
 @media(max-width:840px) and (max-height:570px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card.auth-card{gap:5px!important}
  #authGate#authGate[data-ms-login-layout] .auth-legal-links .ms-login-copyright{font-size:11px}
 }
 /* A short or zoomed screen and expanded help must never clip interactive content. */
 @media(max-height:500px){
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout]:has(#loginForm) .auth-card.auth-card{justify-content:flex-start!important}
  html.auth-locked body.auth-locked #authGate#authGate[data-ms-login-layout] .ms-login-header.ms-login-header{position:relative!important}
 }
 `;
  document.head.append(loginStyle);
  const appearance=card.querySelector('[data-mattsystem-appearance]');let appearanceRow=appearance?.closest('.mattsystem-appearance');
  if(appearance&&appearanceRow){
   // Access preference is separate from the authenticated workspace. No credentials or session data are stored.
   const key='mattsystem_login_appearance_v1',allowed=['light','dark','auto'],media=window.matchMedia('(prefers-color-scheme: dark)');
   let preference='dark';try{const value=localStorage.getItem(key);if(allowed.includes(value))preference=value}catch(_){}
   const theme=document.createElement('button');theme.type='button';theme.className='ms-login-theme-toggle';theme.dataset.msLoginAppearance='';
   const moon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z"/></svg>';
   const sun='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
   const row=document.createElement('div');row.className='mattsystem-appearance';row.append(theme);appearanceRow.replaceWith(row);appearanceRow=row;
   const apply=()=>{const palette=preference==='auto'?(media.matches?'dark':'light'):preference;gate.dataset.msLoginPalette=palette;const dark=palette==='dark';theme.innerHTML=dark?sun:moon;const label=dark?'Cambiar a modo claro':'Cambiar a modo oscuro';theme.setAttribute('aria-label',label);theme.title=label;translateSurface(theme);};
   theme.addEventListener('click',()=>{preference=gate.dataset.msLoginPalette==='dark'?'light':'dark';try{localStorage.setItem(key,preference)}catch(_){}apply()});
   media.addEventListener?.('change',()=>{if(preference==='auto')apply()});apply();
  }
  const wrapper=document.createElement('div');wrapper.className='ms-login-main';access.before(wrapper);
  const header=document.createElement('div');header.className='ms-login-header';wrapper.before(header);
  const brand=card.querySelector('.auth-brand');if(brand)header.append(brand);header.append(languageSelect('login'));if(appearanceRow)header.append(appearanceRow);
  wrapper.append(access);const commercial=card.querySelector('.auth-commercial-link'),footnote=card.querySelector('.auth-footnote');
  if(commercial)wrapper.append(commercial);if(footnote)wrapper.append(footnote);
  const legal=card.querySelector('.auth-legal-links');if(legal){const copy=document.createElement('span');copy.className='ms-login-copyright';copy.textContent='© 2026 MATTSYSTEM · V1';legal.prepend(copy)}
  function layoutForm(){
   const form=access.querySelector('#loginForm'),forgot=access.querySelector('#loginForgotAccess'),button=form?.querySelector('#authLoginButton'),password=form?.querySelector('#authPassword');
   if(!form||!forgot||!button||!password||form.dataset.msLoginPolished)return;
   form.dataset.msLoginPolished='true';const row=forgot.parentElement;row.classList.add('ms-login-forgot');button.before(row);
   const caps=document.createElement('p');caps.className='ms-login-caps';caps.hidden=true;caps.setAttribute('role','status');caps.textContent='⚠ Bloq Mayús activado';password.closest('.auth-password-field').after(caps);
   const check=event=>{caps.hidden=!event.getModifierState?.('CapsLock')};password.addEventListener('keydown',check);password.addEventListener('keyup',check);password.addEventListener('blur',()=>{caps.hidden=true});
  }
  layoutForm();applyLanguage();new MutationObserver(()=>{layoutForm();translateSurface(gate)}).observe(access,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-label']});
 }
 polishAccess();installAccountLanguage();installOperationLanguage();
 const body=document.body, side=$('#sidebar'), nav=side?.querySelector('.nav-menu'), toggle=$('#menuToggle'), header=$('.topbar.account-topbar'), main=$('.main-content'), content=main?.querySelector('.page-content'), home=$('#page-dashboard'), backdrop=$('#sidebarBackdrop');
 if(!nav||!toggle||!header||!main||!content||!home||!backdrop||$('#msV1Dock'))return;
 const scope='html body[data-ms-client-session][data-ms-v1-shell][data-ms-v1-shell][data-ms-v1-shell]:not(.platform-admin):not(.auth-locked):not(.admin-support-mode)';
 const style=document.createElement('style');style.id='ms-v1-client-shell-style';style.textContent=`
 #menuToggle>.v1-icon{display:none}
 ${scope} #menuToggle>.v1-icon{display:block}
 ${scope} #menuToggle>i{display:none}
 ${scope} .v1-icon{flex:none;display:block}
 ${scope} #msV1DrawerNav .v1-icon{color:var(--v1-purple);width:18px;height:18px}
 ${scope} #msV1Dock button[aria-current=page] .v1-icon{color:var(--v1-gold)}
 #msV1Home,#msV1Bell,#msV1DrawerHeader,#msV1DrawerNav,#msV1DrawerFooter,#msV1Dock,#msV1Context,#msV1Attention{display:none}
 ${scope}{overflow:hidden!important;--v1-navy:#191b3a;--v1-gold:#e9c16a;--v1-paper:#fff;--v1-bg:#f4f5fa;--v1-ink:#23223e;--v1-muted:#66677e;--v1-line:#e3e4ed;--v1-purple:#5942af;--v1-soft:#efebff}
 ${scope.replace("html","html[data-mattsystem-theme=dark]")}{--v1-paper:#232641;--v1-bg:#14162b;--v1-ink:#f5f3ff;--v1-muted:#c3c2d9;--v1-line:#3b3d59;--v1-purple:#d0c3ff;--v1-soft:#383052}
 ${scope} .app-shell,${scope} .main-content{box-sizing:border-box;height:var(--ms-v1-height,100dvh)!important;min-height:0!important;max-height:var(--ms-v1-height,100dvh)!important;width:100%!important;max-width:100%!important;overflow:hidden!important;margin:0!important}
 ${scope} .main-content{display:flex!important;flex-direction:column!important;background:var(--v1-bg)!important}
 ${scope} .topbar.account-topbar{position:relative!important;inset:auto!important;flex:0 0 auto;display:flex!important;align-items:center!important;gap:8px!important;min-height:56px!important;height:auto!important;width:100%!important;box-sizing:border-box;padding:calc(6px + env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) 6px max(12px,env(safe-area-inset-left))!important;background:linear-gradient(110deg,#181a39,#36266a)!important;color:white!important;border:0!important;border-bottom:2px solid var(--v1-gold)!important;z-index:1005!important}
 ${scope} #menuToggle,${scope} #msV1Bell,${scope} #accountMenuToggle{display:flex!important;align-items:center;justify-content:center;flex:none;min-width:44px;min-height:44px;background:#ffffff14!important;color:white!important;border:1px solid #ffffff25!important;border-radius:10px!important;box-shadow:none!important}
 ${scope} #menuToggle i,${scope} #msV1Bell i{font-size:21px}
 ${scope} #msV1Home{display:flex;align-items:center;gap:8px;background:none;border:0;color:white;min-width:0;min-height:44px;padding:0;font:750 14px/1 system-ui;letter-spacing:.025em;cursor:pointer;white-space:nowrap}
 ${scope} #msV1Home img{width:35px;height:35px;border-radius:9px;flex:none}
 ${scope} #msV1Home span{overflow:hidden;text-overflow:ellipsis}
 ${scope} #msV1Home:disabled{opacity:.9;cursor:default}
 ${scope} .topbar.account-topbar .breadcrumb-label{flex:1 1 auto!important;min-width:0!important;display:flex!important;justify-content:center;overflow:hidden;white-space:nowrap;color:#e1def4!important;font-size:12px!important}
 ${scope} #topbarCurrentDate,${scope} #c8Bell,${scope} #msOwnerToolbar,${scope} #msMobileShortcuts{display:none!important}
 ${scope} .topbar.account-topbar .topbar-actions{display:flex!important;align-items:center!important;gap:7px!important;flex:none;margin-left:auto!important;min-width:0!important}
 ${scope} #accountMenuToggle .avatar{background:#ffffff20!important;color:#fff!important}
 ${scope} #accountMenuToggle .avatar[data-v1-initials]:not(:has(img))::before{content:attr(data-v1-initials);font:750 12px/1 system-ui;color:#fff}
 ${scope} #accountMenuToggle .avatar[data-v1-initials]:not(:has(img))>i{display:none!important}
 /* The old fixed shortcut bar must never overlay the V1 dock. */
 ${scope} #msMobileShortcuts#msMobileShortcuts#msMobileShortcuts,${scope} .topbar #c8Bell#c8Bell{display:none!important}
 ${scope} #msV1Home{flex:1 1 auto;min-width:0}
 ${scope} #msV1Home span{color:white!important;display:block!important}
 ${scope} #msV1Bell:not([hidden]){margin-left:auto}
 ${scope} .topbar.account-topbar .breadcrumb-label{flex:0 1 auto!important}
 ${scope} #msV1Dock button span{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:normal;font-size:11px;line-height:1.15}
 /* The existing dashboard period filter owns the original month input. Guard the compact header during initialization. */
 ${scope} .topbar.account-topbar .topbar-actions>#globalMonthPicker:not([hidden]):not(.d-none){display:none!important}
 ${scope} #accountMenuPanel{max-height:calc(var(--ms-v1-height,100dvh) - 76px)!important;overflow-y:auto!important;z-index:1010!important}
 ${scope} #msV1Bell{position:relative}
 ${scope} #msV1Bell[hidden]{display:none!important}
 ${scope} #msV1Bell span:not([hidden]){position:absolute;top:1px;right:1px;background:var(--v1-gold);color:#191b3a;border-radius:10px;padding:2px 4px;font:700 10px/1.1 system-ui}
 ${scope} .page-content{position:relative!important;flex:1 1 0!important;min-height:0!important;max-height:none!important;width:100%!important;max-width:1600px!important;overflow-y:auto!important;overflow-x:hidden!important;overscroll-behavior-y:contain;padding:16px max(16px,env(safe-area-inset-right)) 22px max(16px,env(safe-area-inset-left))!important;scroll-padding:18px 0 30px!important;margin:0 auto!important;background:var(--v1-bg)!important}
 ${scope} #msV1Dock:not([hidden]){display:flex!important;position:relative!important;flex:0 0 auto;justify-content:center;gap:4px;align-items:stretch;min-height:62px;background:var(--v1-navy);border-top:1px solid #454263;padding:5px max(5px,env(safe-area-inset-right)) calc(5px + env(safe-area-inset-bottom)) max(5px,env(safe-area-inset-left));z-index:1000}
 ${scope}[data-ms-v1-keyboard] #msV1Dock{display:none!important}
 ${scope} #msV1Dock button{position:relative;display:grid;align-content:center;justify-items:center;gap:4px;flex:1 1 0;max-width:150px;min-width:0;min-height:53px;padding:5px 2px;background:none;border:0;border-radius:9px;color:#dedcf0;font:650 11px/1.1 system-ui;text-align:center;cursor:pointer}
 ${scope} #msV1Dock i{font-size:20px;line-height:1}
 ${scope} #msV1Dock button span{max-width:100%;overflow:visible;text-overflow:clip;white-space:normal;overflow-wrap:anywhere}
 ${scope} #msV1Dock button[aria-current=page]{background:#5942af;color:white}
 ${scope} #msV1Dock button[aria-current=page] i{color:var(--v1-gold)}
 ${scope} #sidebar.sidebar,${scope}.c8-folded #sidebar.sidebar{display:flex!important;position:fixed!important;top:0!important;left:0!important;bottom:0!important;width:min(84vw,330px)!important;max-width:100%!important;height:var(--ms-v1-height,100dvh)!important;min-height:0!important;max-height:none!important;box-sizing:border-box;flex-direction:column;gap:0!important;padding:0!important;background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:0!important;box-shadow:6px 0 24px #10102b30!important;transform:translateX(-110%)!important;transition:transform .2s ease!important;visibility:hidden;pointer-events:none;z-index:1042!important;overflow:hidden!important}
 ${scope} #sidebar.sidebar.open,${scope}.c8-folded #sidebar.sidebar.open{transform:translateX(0)!important;visibility:visible;pointer-events:auto}
 ${scope} #sidebar.sidebar>.brand,${scope} #sidebar.sidebar>.sidebar-label,${scope} #sidebar.sidebar>.nav-menu,${scope} #sidebar.sidebar>.sidebar-bottom{display:none!important}
 ${scope} #sidebarBackdrop.show{display:block!important;position:fixed!important;inset:0!important;background:#10132b80!important;z-index:1041!important}
 ${scope} #msV1DrawerHeader{display:flex;align-items:center;flex:none;gap:8px;padding:calc(6px + env(safe-area-inset-top)) 10px 6px;border-bottom:1px solid var(--v1-line);background:var(--v1-paper);color:var(--v1-ink)}
 ${scope} #msV1DrawerHeader .v1-drawer-id{flex:1;min-width:0;display:grid;gap:3px}
 ${scope} #msV1DrawerHeader strong,${scope} #msV1DrawerHeader small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 ${scope} #msV1DrawerHeader small{color:var(--v1-muted);font-size:12px}
 ${scope} #msV1DrawerHeader button{color:var(--v1-ink);border:0;border-radius:9px;background:var(--v1-bg);min-width:40px!important;min-height:40px!important;padding:4px!important;margin:0!important;font-size:17px}
 ${scope} #msV1DrawerNav{display:block;flex:1 1 auto;min-height:0;padding:5px 7px 7px!important;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#c1b8e4 transparent;background:var(--v1-paper)!important;color:var(--v1-ink)!important}
 ${scope} #msV1DrawerNav section{margin:0 0 5px!important;padding:0!important}
 ${scope} #msV1DrawerNav h2{font:750 11px/1.2 system-ui;letter-spacing:.035em;text-transform:uppercase;color:var(--v1-muted);background:var(--v1-bg);border-left:3px solid var(--v1-gold);border-radius:6px;padding:4px 8px!important;margin:0 0 2px!important}
 ${scope} #msV1DrawerNav button{width:100%;display:flex;align-items:center;gap:8px!important;text-align:left;min-height:34px!important;min-block-size:34px!important;height:auto!important;border:0;background:var(--v1-paper)!important;color:var(--v1-ink)!important;padding:5px 8px!important;margin:0!important;border-radius:6px;font:600 14px/1.25 system-ui!important;cursor:pointer}
 ${scope} #msV1DrawerNav button i{font-size:16px;color:var(--v1-purple);width:18px;text-align:center}
 ${scope} #msV1DrawerNav button[aria-current=page]{background:var(--v1-soft)!important;color:var(--v1-purple)!important;font-weight:750!important}
 ${scope} #msV1DrawerNav button:hover{background:var(--v1-soft)!important}
 ${scope} #msV1DrawerNav button:focus-visible, ${scope} #msV1DrawerHeader button:focus-visible{outline:2px solid var(--v1-purple);outline-offset:-2px}
 ${scope} #msV1DrawerNav button .v1-icon{flex-shrink:0}
 ${scope} #msV1DrawerNav button span:not(.v1-nav-count){min-width:0;overflow-wrap:anywhere}
 ${scope} :is(#msV1Dock,#msV1DrawerNav,#msV1Home,#msV1Bell,#msV1DrawerHeader) button:focus-visible,${scope} #msV1Home:focus-visible{outline:2px solid var(--v1-gold);outline-offset:-2px}
 ${scope} #msV1DrawerHeader .v1-drawer-avatar{display:grid;place-items:center;width:34px;height:34px;flex:none;border-radius:9px;background:var(--v1-soft);color:var(--v1-purple);font:750 16px/1 system-ui}
 ${scope} #msV1DrawerHeader strong{font-size:15px;line-height:1.2}
 ${scope} #msV1DrawerNav button .v1-nav-count{margin-left:auto;flex:none;background:var(--v1-gold);color:#342614;border-radius:7px;padding:3px 6px;font:700 11px/1.2 system-ui}
 ${scope} #msV1DrawerFooter{display:grid;flex:0 0 auto;gap:4px;padding:5px 9px calc(5px + env(safe-area-inset-bottom));border-top:1px solid var(--v1-line);background:var(--v1-paper);color:var(--v1-ink)}
 ${scope} #msV1DrawerFooter .v1-interface{display:grid;gap:4px}
 ${scope} #msV1DrawerFooter .v1-interface[hidden]{display:none!important}
 ${scope} #msV1DrawerFooter .v1-interface-label{font:750 13px/1.25 system-ui}
 ${scope} #msV1DrawerFooter .v1-versions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
 ${scope} #msV1DrawerFooter button{min-height:34px!important;min-block-size:34px!important;height:auto!important;border:0;border-radius:7px;background:var(--v1-bg);color:var(--v1-purple);font:700 12px/1.2 system-ui!important;padding:4px!important;margin:0!important;cursor:pointer}
 ${scope} #msV1DrawerFooter button[aria-pressed=true]{background:#5942af;color:white}
 ${scope} #msV1DrawerFooter button:disabled{opacity:.62;cursor:default}
 ${scope} #msV1DrawerFooter .v1-drawer-end{display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--v1-line);padding-top:4px}
 ${scope} #msV1DrawerFooter .v1-drawer-end button{min-width:74px;color:var(--v1-ink);display:flex;align-items:center;justify-content:center;gap:6px}
 ${scope} #msV1DrawerFooter small{color:var(--v1-muted);font:700 10px/1.2 system-ui}
 ${scope} #msV1DrawerFooter button:focus-visible{outline:2px solid #a37926;outline-offset:2px}
 @media(max-height:520px){${scope} #msV1DrawerFooter{padding-top:3px;gap:3px}${scope} #msV1DrawerFooter .v1-drawer-end{padding-top:3px}}
 ${scope} #page-dashboard.active{display:flex!important;flex-direction:column;gap:12px}
 ${scope} #page-dashboard.active>.page-heading{order:-30;background:none!important;box-shadow:none!important;border:0!important;border-radius:0!important;padding:4px 0!important;margin:0!important;min-height:0!important}
 ${scope} #page-dashboard.active>.page-heading:before{display:none!important}
 ${scope} #page-dashboard.active>.page-heading .eyebrow,${scope} #page-dashboard.active>.page-heading .heading-icon{display:none!important}
 ${scope} #page-dashboard.active>.page-heading h1{font-size:clamp(21px,4vw,29px)!important;color:var(--v1-ink)!important;margin:0!important}
 ${scope} #page-dashboard.active>.page-heading .page-subtitle{font-size:12px!important;line-height:1.35!important;max-width:70ch}
 ${scope} #readinessBusinessIdentity:not([hidden]){order:-40;margin:0!important;padding:10px 12px!important;background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;box-shadow:none!important;border-radius:12px!important}
 ${scope} #readinessBusinessIdentity #readinessBusinessTitle{font-size:16px!important}
 ${scope} #msV1Context:not([hidden]){display:flex;order:-39;align-items:center;gap:8px;margin:0;padding:9px 11px;background:var(--v1-soft);color:var(--v1-ink);border-radius:9px;font:600 12px/1.3 system-ui}
 ${scope} #msV1Attention:not([hidden]){display:flex;order:-38;align-items:center;gap:9px;border:1px solid #c09239;background:var(--v1-paper);color:var(--v1-ink);border-radius:12px;padding:10px 12px;min-height:46px;text-align:left;font:650 13px/1.3 system-ui}
 ${scope} #msV1Attention i{color:#b88329}
 ${scope} #msV1Attention span:last-child{margin-left:auto;color:var(--v1-purple)}
 ${scope} #msSatisfactionClient:not([hidden]){order:-37}
 ${scope} #readinessOnboarding:not([hidden]){order:-36}
 ${scope} #msClientDaily:not([hidden]){order:-35}
 ${scope} #msEasyToday:not([hidden]){order:-24}
 ${scope} #msClientPeriodFilter:not([hidden]){order:-23}
 ${scope} #page-dashboard.active>.summary-grid{order:-22;gap:10px!important;margin:0!important}
 ${scope} #page-dashboard.active :is(.panel,.summary-card){border-radius:13px!important;border:1px solid var(--v1-line)!important;background:var(--v1-paper)!important;box-shadow:0 2px 8px #24234d08!important}
 ${scope} #page-dashboard.active>.panel{margin-block:0!important}
 ${scope} #page-dashboard.active .summary-card{padding:12px!important;min-width:0!important}
 ${scope} #page-dashboard.active .summary-tag{display:none!important}
 ${scope} #page-dashboard.active .summary-card h2{font-size:clamp(17px,4.7vw,26px)!important;overflow-wrap:anywhere}
 ${scope} #page-dashboard.active .summary-label{font-size:12px!important}
 ${scope} #page-dashboard.active .ms-daily-head h3{font-size:16px!important}
 ${scope} #page-dashboard.active #msExperienceDailyDescription{font-size:12px!important;margin-bottom:8px!important}
 /* Level changes affect presentation, never the menu authorization set. */
 ${scope} #page-dashboard #msClientDailyActions.ms-daily-grid{display:grid!important;gap:7px!important;grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope} #page-dashboard #msClientDaily .ms-daily-head{gap:8px!important;margin-bottom:8px!important}
 ${scope} #page-dashboard #msClientDaily #msExperienceDailyDescription{display:none!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action:not([hidden]){padding:8px 9px!important;min-height:52px!important;gap:8px!important;align-items:center!important;border-radius:9px!important;background:var(--v1-bg)!important;border:1px solid var(--v1-line)!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action>svg{color:var(--v1-purple);background:var(--v1-soft);border-radius:7px;padding:6px;width:30px;height:30px;box-sizing:border-box;flex:none}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action>i{width:30px!important;height:30px!important;flex:0 0 30px!important;font-size:16px!important;background:var(--v1-soft)!important;color:var(--v1-purple)!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action strong{font-size:13px!important;color:var(--v1-ink)!important;line-height:1.3!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action small{display:none!important}
 ${scope} #page-dashboard #msClientDailyActions .ms-daily-action::after{display:none!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions .ms-daily-action:not([hidden]){min-height:58px!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions .ms-daily-action small{display:block!important;color:var(--v1-muted)!important;font-size:12px!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions .ms-daily-action:not(:first-child){display:none!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions .ms-daily-action:first-child{background:#5942af!important;color:white!important;min-height:48px!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions .ms-daily-action:first-child strong{color:white!important}
 ${scope}[data-ms-experience="simple"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}
 ${scope} #msV1Context{justify-content:space-between}
 ${scope} #msV1Context .v1-context-version{margin-left:auto;white-space:nowrap;color:var(--v1-purple);font-weight:750}
 ${scope} #msV1DrawerFooter .v1-version-hint{font-size:11px;line-height:1.35;color:var(--v1-muted);margin:0}
 ${scope} #page-dashboard.active{gap:8px!important}
 ${scope} #page-dashboard:has(#msV1Context:not([hidden])) #msDashboardExperienceLabel{display:none!important}
 ${scope} #page-dashboard.active>.page-heading .page-subtitle{color:var(--v1-muted)!important}
 ${scope} #page-dashboard.active>.page-heading .ms-home-labels:has(#msClientPlanLabel[hidden]){display:none!important}
 ${scope} #page-dashboard.active>.page-heading h1{font-size:19px!important;line-height:1.25!important}
 ${scope} #page-dashboard.active>.page-heading .btn.btn-bakery:not([hidden]){min-height:44px!important;padding:7px 12px!important;background:#5942af!important;color:#fff!important}
 ${scope} .page-content .ms-experience-details:not(.ms-experience-expanded)>summary{padding:9px 11px!important;min-height:44px!important;border:1px solid var(--v1-line)!important;border-radius:9px!important;color:var(--v1-ink)!important;background:var(--v1-paper)!important;font-size:13px!important}
 ${scope} .page-content .ms-experience-details.ms-experience-expanded>summary{display:none!important}
 ${scope} #page-dashboard>.ms-experience-details{margin:0!important}
 
 ${scope} #readinessBusinessIdentity:not([hidden]){margin:0!important}
 ${scope} #page-dashboard #msClientDaily{margin:0!important}
 ${scope} #page-dashboard #msClientDailyHelp{min-height:40px!important;padding:6px 10px!important}
 ${scope} #page-dashboard #readinessBusinessTitle{font-size:17px!important}
 ${scope} #page-dashboard #readinessBusinessIdentity .d-flex{gap:9px!important}
 ${scope} #page-dashboard #readinessBusinessIdentity .ms-store-icon{width:38px!important;height:38px!important}
 ${scope} .page-content .panel :is(.panel-heading,.section-heading){margin-bottom:8px!important}
 ${scope} .page-content .panel :is(h2,h3){overflow-wrap:anywhere}
 ${scope} .page-content .form-label{font-size:13px!important;line-height:1.35!important;margin-bottom:5px!important}
 ${scope} .page-content .row.g-3{row-gap:10px!important}
 ${scope} .page-content .btn:not(.btn-icon){white-space:normal!important}
 ${scope} .page-content #erpRequestModuleButton{background:var(--v1-paper)!important;color:var(--v1-purple)!important;border:1px solid var(--v1-line)!important;min-height:40px!important}
 ${scope} #licensedModuleContent>.page-heading:has(#erpRequestModuleButton){border:0!important;min-height:0!important;margin:0 0 6px!important;padding:0!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading{position:static!important;align-items:center!important;padding:10px 12px!important}
 ${scope} #licensedModuleDescription{font-size:12px!important;line-height:1.35!important}
 @media(max-width:370px){${scope} #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}}

 ${scope}[data-ms-experience="simple"] #msClientDailyActions{grid-template-columns:minmax(0,1fr)!important}
 /* The dashboard's actual summary panels are wrapped by the saved experience
    controller. Give those wrappers real layout boxes so their order is reliable. */
 ${scope} #page-dashboard.active>.ms-experience-details{display:block!important;min-width:0}
 ${scope} #page-dashboard .ms-experience-details:has(> :is([hidden],.d-none,.ms-dashboard-hidden)),
 ${scope} #page-dashboard .ms-experience-details:has(> .summary-grid:not(:has(>.summary-card:not(.ms-dashboard-hidden):not([hidden]):not(.d-none)))){display:none!important}
 ${scope} #page-dashboard.active>.ms-experience-details:has(>.summary-grid){order:-22}
 ${scope} #page-dashboard.active>.ms-experience-details:has(>#msEasyToday){order:-24}
 ${scope} #page-dashboard.active>.ms-experience-details:has(>#msSmartSummary){order:-21}
 ${scope} #page-dashboard.active .summary-grid{gap:8px!important;margin:0!important}
 ${scope} #page-dashboard.active #readinessOnboarding{order:-12}
 ${scope} #page-dashboard.active>.page-heading{order:-11}
 ${scope} #page-dashboard.active>.content-grid{order:-10;gap:10px!important}
 ${scope} #page-dashboard.active .content-grid>.ms-experience-details.ms-experience-expanded{display:contents}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active #msClientPeriodFilter{order:-36}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.ms-experience-details:has(>.summary-grid),
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.summary-grid{order:-35}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.ms-experience-details:has(>#msEasyToday),
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>#msEasyToday{order:-34}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active #msClientDaily{order:-33}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.ms-experience-details:has(>#msSmartSummary){order:-32}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active>.content-grid{order:-31}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active .summary-card{border-top:2px solid var(--v1-purple)!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active .summary-card.pending-card{border-top-color:#bd913f!important}
 ${scope}[data-ms-experience="complete"] #page-dashboard.active .summary-foot{display:flex!important;flex-wrap:wrap;gap:4px}
 @media(max-width:640px){${scope} #page-dashboard.active .summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
 @media(max-width:370px){${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:minmax(0,1fr)!important}}
 @media(min-width:900px){${scope}[data-ms-experience="complete"] #page-dashboard #msClientDailyActions.ms-daily-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
 /* Sector boards use the same controls, with compact grouped rows and accessible summaries. */
 ${scope} .work-body>details,${scope} .work-body [data-entry]{border:1px solid var(--v1-line)!important; border-radius:9px; padding:0 10px!important;margin:7px 0!important;background:var(--v1-paper)}
 ${scope} .work-body summary{min-height:44px;display:list-item;padding:11px 0!important;line-height:1.35;cursor:pointer;color:var(--v1-ink);font-weight:650;overflow-wrap:anywhere}
 ${scope} .work-body details[open]>summary{border-bottom:1px solid var(--v1-line);margin-bottom:8px}
 ${scope} .work-body details[open]{padding-bottom:10px!important}
 ${scope} .work-body [data-entry] details{margin:8px 0}
 ${scope} .work-body .btn-primary{background:#5942af!important;border-color:#5942af!important;color:#fff!important}
 ${scope} .work-body>input[type=search]{margin:10px 0!important}
 /* Shared private workspaces. The existing panel/form nodes and handlers remain intact. */
 ${scope} .page-content{max-width:1200px!important}
 ${scope} .page-content .page-view.active:not(#page-dashboard)>.page-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:0 0 12px!important;margin:0 0 12px!important;min-height:0!important;background:none!important;box-shadow:none!important;border:0!important;border-bottom:1px solid var(--v1-line)!important;border-radius:0!important}
 ${scope} .page-content :is(.page-heading,.licensed-module-panel-heading) h1,${scope} #licensedModuleTitle{font-size:clamp(20px,3vw,26px)!important;line-height:1.25!important;margin:0!important;color:var(--v1-ink)!important}
 ${scope} .page-content .page-heading .eyebrow,${scope} #licensedModulePanel>.licensed-module-panel-heading .eyebrow{display:none!important}
 ${scope} .page-content :is(.page-heading,.licensed-module-panel-heading) .page-subtitle{font-size:13px!important;line-height:1.4!important;margin:4px 0 0!important;color:var(--v1-muted)!important}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel,.licensed-module-card){border-radius:12px!important;box-shadow:0 2px 8px #24234d08!important;border:1px solid var(--v1-line)!important}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel){padding:14px!important}
 ${scope} .page-content :is(.panel-heading,.section-heading){gap:9px!important;margin-bottom:10px!important;min-height:0!important}
 ${scope} .page-content :is(.panel-heading h2,.panel-heading h3,.settings-card h3){font-size:clamp(16px,2.5vw,19px)!important;line-height:1.3!important}
 ${scope} .page-content :is(.btn,.form-control,.form-select){min-height:40px!important;font-size:14px!important}
 ${scope} .page-content .btn{padding:7px 12px!important;border-radius:9px!important}
 ${scope} .page-content :is(.btn-bakery,.ms-pos-primary){background:#5942af!important;border-color:#5942af!important;color:#fff!important}
 ${scope} .page-content .btn-outline-bakery{color:var(--v1-purple)!important;border-color:#bdb2e4!important;background:var(--v1-paper)!important}
 ${scope} .page-content :is(.btn-bakery,.ms-pos-primary):hover{background:#46348e!important;border-color:#46348e!important}
 ${scope} .page-content #erpTabs[hidden],${scope} .page-content #erpTabs[data-v1-all-duplicated],${scope} .page-content #erpTabs [data-v1-duplicate]{display:none!important}
 ${scope} #licensedModuleContent>.page-heading>div:first-child:has(>h1):not(:has(button,input,select,a)){display:none!important}
 ${scope} #licensedModuleContent>.page-heading:has(>div:nth-child(2)>button[hidden]){display:none!important}
 ${scope} .page-content .ms-kitchen-order>div:first-child{display:flex;gap:6px;flex-wrap:wrap;justify-content:space-between}
 ${scope} .page-content .ms-kitchen-order small.d-block{display:block}
 ${scope} .page-content .ms-inventory-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}
 ${scope} .page-content .ms-inventory-summary>div{display:grid;gap:3px;padding:9px;background:var(--v1-bg);border-radius:9px}
 ${scope} .page-content .ms-inventory-item{display:flex;align-items:center;justify-content:space-between;gap:9px;padding:10px 0;border-bottom:1px solid var(--v1-line)}
 ${scope} .page-content .ms-inventory-item small,${scope} .page-content .ms-stock-badge{display:block}
 ${scope} .page-content .ms-stock-value{text-align:right;flex:none}
 ${scope} .page-content #catalogPageContent .ms-catalog-tab{min-height:48px!important;border-radius:9px!important}

 ${scope} .page-content :is(.table th,.table td){padding:9px 10px!important;vertical-align:middle!important}
 ${scope} .page-content .table-responsive{max-width:100%;overflow-x:auto}
 ${scope} .page-content #licensedModulesGrid .licensed-module-card:not([hidden]){min-height:0!important;padding:12px!important;align-self:stretch}
 ${scope} .page-content #licensedModulesGrid{gap:10px!important}
 ${scope}.licensed-module-modal-active::after{display:none!important;content:none!important}
 ${scope}.licensed-module-modal-active #page-modulos.active>:not(#licensedModulePanel){display:none!important}
 ${scope} #licensedModulePanel.licensed-module-modal-open:not([hidden]){position:relative!important;inset:auto!important;z-index:auto!important;max-height:none!important;overflow:visible!important;padding:0!important;margin:0!important;width:100%!important;background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:0 0 12px!important;border-bottom:1px solid var(--v1-line)}
 ${scope} #licensedModulePanel #licensedModuleContent{margin-top:12px!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view)>.page-heading{background:transparent!important;color:var(--v1-ink)!important;box-shadow:none!important;border-radius:0!important;border-left:0!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view)>.page-heading h1{color:var(--v1-ink)!important;font-size:clamp(20px,3vw,26px)!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view)>.page-heading .page-subtitle{color:var(--v1-muted)!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view) :is(.btn-bakery,.ms-pos-primary){background:#5942af!important;border-color:#5942af!important;color:white!important}
 ${scope} .page-content :is(#page-erp,#page-carta,#page-catalogo,#licensedModuleContent,.page-view) .btn-outline-bakery{color:var(--v1-purple)!important;border-color:#bdb2e4!important;background:var(--v1-paper)!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading{background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:1px solid var(--v1-line)!important;border-radius:12px!important;padding:12px!important;box-shadow:none!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading #licensedModuleTitle{color:var(--v1-ink)!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading #licensedModuleDescription{color:var(--v1-muted)!important}
 ${scope} #licensedModulePanel .licensed-module-panel-heading #closeLicensedModule{background:var(--v1-bg)!important;color:var(--v1-purple)!important;border:1px solid var(--v1-line)!important}
 ${scope} #licensedModuleContent>.page-heading{padding:0 0 10px!important;margin:0 0 10px!important}
 ${scope} :is(#erpContent,#cartaPageContent,#catalogPageContent,#licensedModuleContent){min-width:0;max-width:100%}
 ${scope} .page-content .ms-kitchen-order{padding:10px!important;margin-bottom:8px!important;min-height:0!important}
 ${scope} .page-content [data-kitchen-board] .row{row-gap:10px!important}
 ${scope} .page-content [data-pos-panel] .ms-pos-primary{min-height:46px!important;padding:9px 12px!important}
 ${scope} .page-content :is([data-pos-form],[data-kitchen-board],#erpContent,#catalogPageContent) :is(input,select,textarea){max-width:100%}
 @media(max-width:600px){
  ${scope} .page-content :is(.panel,.settings-card,.table-panel){padding:11px!important}
  ${scope} .page-content :is(.btn,.form-control,.form-select){min-height:44px!important}
  ${scope} .page-content :is(input.form-control,select.form-select,textarea.form-control){font-size:16px!important}
  ${scope} .page-content .page-view.active:not(#page-dashboard)>.page-heading{align-items:flex-start}
 }
 @media(max-width:600px){
 ${scope} .topbar.account-topbar{gap:6px!important;padding-inline:max(8px,env(safe-area-inset-left)) max(8px,env(safe-area-inset-right))!important}
 ${scope} #msV1Home{font-size:12px;flex:1 1 auto;overflow:hidden}
 ${scope} #msV1Home img{width:31px;height:31px}
 ${scope} .topbar.account-topbar .breadcrumb-label{position:absolute!important;width:1px!important;height:1px!important;clip-path:inset(50%);overflow:hidden!important}
 ${scope} #accountMenuToggle :is(.account-trigger-label,.user-chevron){display:none!important}
 ${scope} #accountMenuToggle{padding:4px!important}
 ${scope} #msWorkModeExit:not([hidden]){max-width:65px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 ${scope} .page-content{padding:11px max(10px,env(safe-area-inset-right)) 18px max(10px,env(safe-area-inset-left))!important}
 ${scope} #page-dashboard.active>.summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 ${scope} #page-dashboard.active .summary-card{padding:10px!important}
 ${scope} #page-dashboard.active .summary-foot{font-size:10px!important}
 }
 @media(prefers-reduced-motion:reduce){${scope} #sidebar.sidebar{transition:none!important}}
 /* V1 unified contrast 20261220-2: one color system for private workspaces.
    Pair backgrounds and foregrounds, including dynamically moved ERP headers. */
 ${scope} .page-content{
  --ms-ui-bg:var(--v1-bg);--ms-ui-surface:var(--v1-paper);--ms-ui-ink:var(--v1-ink);--ms-ui-muted:var(--v1-muted);--ms-ui-border:var(--v1-line);
  --ms-ui-accent:var(--v1-purple);--ms-ui-accent-ink:var(--v1-purple);--ms-ui-accent-soft:var(--v1-soft);
  --ms-canvas:var(--v1-bg);--ms-surface:var(--v1-paper);--ms-text:var(--v1-ink);--ms-muted:var(--v1-muted);--ms-border:var(--v1-line);
  --ms-accent:var(--v1-purple);--ms-accent-text:var(--v1-purple);--ms-accent-soft:var(--v1-soft);--ms-control:var(--v1-paper);--ms-accent-strong:#5942af;
  --bs-body-color:var(--v1-ink);--bs-body-bg:var(--v1-paper);--bs-secondary-color:var(--v1-muted);--bs-border-color:var(--v1-line);
  color:var(--v1-ink)!important;background-color:var(--v1-bg)!important;
 }
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading{
  background-color:var(--v1-paper)!important;background-image:none!important;color:var(--v1-ink)!important;
  border:1px solid var(--v1-line)!important;border-inline-start:3px solid var(--v1-purple)!important;border-radius:10px!important;
  box-shadow:none!important;padding:11px 13px!important;margin:0 0 12px!important;min-height:0!important;height:auto!important;isolation:isolate;
 }
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading::before,${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading::after{display:none!important;content:none!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading :is(h1,h2,.heading-page-icon){color:var(--v1-ink)!important;-webkit-text-fill-color:currentColor}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading .page-subtitle{color:var(--v1-muted)!important;-webkit-text-fill-color:currentColor}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading>div:first-child{background:none!important;color:inherit!important;min-width:0;flex:1 1 auto!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading{background:transparent!important;border:0!important;padding:4px 0!important;margin:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent>.page-heading{background:transparent!important;border:0!important;padding:0 0 8px!important;margin:0 0 8px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.summary-card,.table-panel,.invoices-panel,.invoice-summary-card,.licensed-module-card):not(.alert):not(.badge){background-color:var(--v1-paper)!important;background-image:none!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel-heading,.table-heading,.section-heading,.invoice-toolbar,.filter-bar){background-color:transparent!important;background-image:none!important;color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.table-panel,.summary-card) :is(.panel-heading,.section-heading,.table-heading)>:is(h2,h3,h4),
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.table-panel,.summary-card)>:is(h2,h3,h4){color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.panel,.settings-card,.summary-card,.table-panel) .text-muted:not(.badge):not(.btn):not(.ms-pos-primary *){color:var(--v1-muted)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.form-control,.form-select,.filter-select){background-color:var(--v1-paper)!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.form-control,.form-select)::placeholder{color:var(--v1-muted)!important;opacity:1}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.form-label,.form-check-label){color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.table,.data-table,.invoice-table){--bs-table-color:var(--v1-ink);--bs-table-bg:var(--v1-paper);--bs-table-striped-color:var(--v1-ink);--bs-table-striped-bg:var(--v1-bg);--bs-table-hover-color:var(--v1-ink);--bs-table-hover-bg:var(--v1-soft);--bs-table-border-color:var(--v1-line);color:var(--v1-ink)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.table,.data-table,.invoice-table) thead th{background:var(--v1-soft)!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-bakery,.btn-primary,.ms-pos-primary):not(:disabled):not(.disabled){background:#5942af!important;border-color:#5942af!important;color:white!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-outline-bakery,.btn-outline-primary,.btn-outline-secondary):not(:disabled):not(.disabled):not(.active){background:var(--v1-paper)!important;border-color:var(--v1-purple)!important;color:var(--v1-purple)!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-bakery,.btn-primary,.ms-pos-primary):not(:disabled):not(.disabled):hover{background:#46348e!important;border-color:#46348e!important;color:white!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.btn-outline-bakery,.btn-outline-primary,.btn-outline-secondary):not(:disabled):not(.disabled):hover{background:var(--v1-soft)!important;color:var(--v1-purple)!important}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border{border-color:var(--v1-line)!important;border-radius:10px!important;background:var(--v1-bg)!important;padding:12px!important}
 ${scope} .page-content [data-kitchen-board]>.row>section h4{color:var(--v1-ink)!important;font-weight:650}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border .badge.bg-primary{background:#5942af!important;color:white!important}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border .badge.bg-warning{background:#f2cd75!important;color:#35260b!important}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border .badge.bg-success{background:#176d4d!important;color:white!important}
 ${scope} .page-content [data-kitchen-board]>div:first-child .btn{min-height:44px!important}
 ${scope} .page-content .page-footer{color:var(--v1-muted)!important;border-color:var(--v1-line)!important;font-size:12px!important;padding-top:14px!important}
 ${scope} .page-content .page-footer :is(a,button){color:var(--v1-purple)!important;font-size:12px!important}
 @media(max-width:600px){${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content :is(.page-view[id],#licensedModuleContent,#page-erp) .page-heading{padding:10px 11px!important;gap:8px!important}${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #page-dashboard.active>.page-heading,${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content #licensedModuleContent>.page-heading{padding:4px 0!important}}
 /* Compact legacy page headings even when the previous mobile layout used a vertical flex axis. */
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading{display:flex!important;flex-flow:row wrap!important;align-items:center!important;align-content:flex-start!important;justify-content:space-between!important;gap:9px!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>div:first-child{flex:1 1 220px!important;min-height:0!important}
 ${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>.heading-actions{flex:0 1 auto!important;min-height:0!important;margin:0!important}
 @media(max-width:600px){${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>div:first-child{flex:1 1 100%!important}${scope}[data-ms-v1-shell][data-ms-v1-shell] .page-content .page-view.active:not(#page-dashboard)>.page-heading>.heading-actions{width:100%;flex:1 1 100%!important}}
 /* V1 client workspace polish 20261220-3. Shared private UI only; no public storefront or platform-admin selectors. */
 ${scope} .page-content{--v1-control-radius:9px;--v1-panel-gap:12px;font-size:14px;line-height:1.5}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel,.invoice-summary-card,.licensed-module-card){min-width:0}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel)+:is(.panel,.settings-card,.table-panel){margin-top:var(--v1-panel-gap)!important}
 ${scope} .page-content :is(.panel,.settings-card,.table-panel) :is(h2,h3,h4){overflow-wrap:anywhere}
 ${scope} .page-content :is(.panel-heading,.section-heading,.table-heading){display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:10px!important}
 ${scope} .page-content :is(.panel-heading,.section-heading,.table-heading)>div{min-width:0;flex:1 1 160px}
 ${scope} .page-content :is(.panel-heading,.section-heading,.table-heading) p{margin:3px 0 0!important;color:var(--v1-muted)!important;line-height:1.4}
 ${scope} .page-content :is(.summary-grid,.invoice-summary-grid,.settings-grid,.content-grid){gap:var(--v1-panel-gap)!important}
 ${scope} .page-content :is(.summary-card,.invoice-summary-card){padding:12px!important}
 ${scope} .page-content :is(.summary-label,.invoice-summary-card small){color:var(--v1-muted)!important}
 ${scope} .page-content :is(.settings-tabs,.heading-actions,.filter-bar,.invoice-toolbar,.table-bottom-actions){display:flex;flex-wrap:wrap;align-items:center;gap:8px!important}
 ${scope} .page-content :is(.settings-tab,.ms-catalog-tab){display:flex;align-items:center;justify-content:center;gap:8px;padding:9px 12px!important;min-height:44px!important;color:var(--v1-ink)!important;background:var(--v1-paper)!important;border:1px solid var(--v1-line)!important;border-radius:9px!important;white-space:normal}
 ${scope} .page-content :is(.settings-tab.active,.ms-catalog-tab[aria-pressed=true]){background:var(--v1-soft)!important;color:var(--v1-purple)!important;border-color:var(--v1-purple)!important;font-weight:700}
 ${scope} .page-content :is(.search-field,.date-field,.filter-select,.preference-select){min-width:0;max-width:100%;border-radius:9px!important}
 ${scope} .page-content :is(.search-field,.date-field,.filter-select,.preference-select){background:var(--v1-paper)!important;color:var(--v1-ink)!important;border-color:var(--v1-line)!important}
 ${scope} .page-content :is(.search-field,.date-field) input{background:transparent!important;color:var(--v1-ink)!important;min-width:0}
 ${scope} .page-content :is(.form-control,.form-select,.filter-select,.preference-select){border-radius:var(--v1-control-radius)!important;min-height:44px!important;font-size:14px!important;line-height:1.4!important;box-shadow:none!important}
 ${scope} .page-content :is(.form-control,.form-select,.filter-select,.preference-select):focus-visible{outline:2px solid var(--v1-purple)!important;outline-offset:2px}
 ${scope} .page-content :is(.form-label,.settings-form>label){font-size:13px!important;line-height:1.35!important;font-weight:650;margin-bottom:5px!important}
 ${scope} .page-content :is(.settings-form,.row[data-erp-form]){row-gap:10px!important}
 ${scope} .page-content .btn{min-height:44px!important;line-height:1.35!important;white-space:normal!important;max-width:100%;font-size:13px!important;box-shadow:none!important}
 ${scope} .page-content .btn:focus-visible,${scope} .page-content :is(.settings-tab,.ms-catalog-tab):focus-visible{outline:2px solid var(--v1-purple)!important;outline-offset:2px}
 ${scope} .page-content .btn-outline-danger:not(:disabled){color:#b42338!important;background:var(--v1-paper)!important;border:1px solid #b42338!important}
 ${scope.replace("html","html[data-mattsystem-theme=dark]")} .page-content .btn-outline-danger:not(:disabled){color:#ffb4bf!important;border-color:#ffb4bf!important}
 ${scope} .page-content :is(.preference-row,.category-list,.info-note,.empty-state){border-color:var(--v1-line)!important;color:var(--v1-ink)!important}
 ${scope} .page-content :is(.info-note,.empty-state){background:var(--v1-bg)!important;border-radius:10px!important;padding:12px!important}
 ${scope} .page-content .table-responsive{border:1px solid var(--v1-line)!important;border-radius:10px;overscroll-behavior-x:contain}
 ${scope} .page-content :is(.table,.data-table,.invoice-table){margin-bottom:0!important}
 ${scope} .page-content :is(.table,.data-table,.invoice-table) tbody td{border-color:var(--v1-line)!important}
 ${scope} .page-content .table-bottom{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
 ${scope} .page-content [data-kitchen-board]>div:first-child,${scope} .page-content [data-kitchen-board]>div:first-child>div:last-child,${scope} .page-content [data-kitchen-board]>.row>section>.border>div:first-child{display:flex!important;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px!important}
 ${scope} .page-content [data-kitchen-board]>div:first-child>div:last-child{justify-content:flex-start}
 ${scope} .page-content [data-kitchen-board]>.row>section>.border>div:first-child h4{margin:0!important}
 ${scope} .page-content [data-kitchen-board] .badge{display:inline-flex!important;align-items:center;justify-content:center;min-width:27px;min-height:25px;border-radius:7px;padding:4px 8px;font-size:12px!important;font-weight:750}
 ${scope} .page-content [data-kitchen-board] .ms-kitchen-order ul{padding-left:0;list-style:none}
 ${scope} .page-content [data-kitchen-board] .ms-kitchen-order li{padding:8px 0;border-bottom:1px solid var(--v1-line)}
 ${scope} .page-content [data-kitchen-board] .ms-kitchen-order button[data-kitchen-order]{width:100%}
 ${scope} .page-content .ms-inventory-item{padding:10px!important;gap:12px!important}
 ${scope} .page-content .ms-inventory-item>div:first-child{min-width:0;overflow-wrap:anywhere}
 ${scope} .page-content .ms-stock-badge{display:block!important;width:max-content;margin-left:auto;margin-top:3px;padding:3px 6px;border-radius:6px;font:650 11px/1.35 system-ui;background:#e4f3eb!important;color:#176247!important}
 ${scope} .page-content [data-stock-state=low] .ms-stock-badge{background:#fff0cc!important;color:#75500c!important}
 ${scope} .page-content [data-stock-state=out] .ms-stock-badge{background:#ececf1!important;color:#4e5060!important}
 ${scope} .page-content #erpBranchSelect{width:100%;max-width:360px}
 ${scope} .page-content .erp-line-item{border:1px solid var(--v1-line);padding:10px!important;border-radius:10px;background:var(--v1-bg);margin:0 0 10px!important}
 ${scope} .page-content .erp-line-item [data-erp-remove-row]{min-width:44px}
 ${scope} #accountMenuPanel{background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:1px solid var(--v1-line)!important;border-radius:13px!important;box-shadow:0 7px 25px #14162b35!important;padding:10px!important;overscroll-behavior:contain}
 ${scope} #accountMenuPanel :is(.account-menu-heading,.account-group-label){color:var(--v1-muted)!important}
 ${scope} #accountMenuPanel :is(.account-action,.ms-experience-setting){color:var(--v1-ink)!important;background:var(--v1-paper)!important;border-radius:8px!important;min-height:44px}
 ${scope} #accountMenuPanel .account-action:hover{background:var(--v1-soft)!important;color:var(--v1-purple)!important}
 ${scope} #accountMenuPanel .account-action i{color:var(--v1-purple)!important}
 ${scope} #accountMenuPanel .account-menu-identity{color:var(--v1-ink)!important;background:var(--v1-bg)!important;border-radius:9px!important;padding:9px!important}
 ${scope} #accountMenuPanel .account-menu-identity small{color:var(--v1-muted)!important}
 ${scope} #accountMenuPanel select{background:var(--v1-paper)!important;color:var(--v1-ink)!important;border:1px solid var(--v1-line)!important;border-radius:8px;min-height:44px}
 @media(max-width:600px){
  ${scope} .page-content :is(.form-control,.form-select,.filter-select,.preference-select){font-size:16px!important}
  ${scope} .page-content :is(.settings-tabs,.heading-actions,.filter-bar,.invoice-toolbar){gap:7px!important}
  ${scope} .page-content .settings-tabs>.settings-tab{flex:1 1 135px}
  ${scope} .page-content .erp-purchase-item{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px!important}
  ${scope} .page-content .erp-purchase-item>div{width:auto!important;min-width:0;max-width:100%;padding:0!important}
  ${scope} .page-content .erp-purchase-item>div:first-child{grid-column:1/-1}
  ${scope} .page-content #licensedModulePanel .licensed-module-panel-heading{gap:8px!important}
  ${scope} .page-content #licensedModulePanel .licensed-module-panel-heading>div:first-child{flex:1 1 170px;min-width:0}
 }
 @media(max-width:360px){${scope} .page-content .erp-purchase-item{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}${scope} .page-content .erp-purchase-item>div:last-child{grid-column:1/-1;justify-self:end}}

 `;
 document.head.append(style);
 function make(tag,id,cls){const node=document.createElement(tag);if(id)node.id=id;if(cls)node.className=cls;return node;}
 const iconPaths={
  'bi-plus-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m-4.5 9h9M12 7.5v9','bi-dash-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m-4.5 9h9','bi-calendar-event':'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18m-14 5h3m4 0h3','bi-list':'M4 6h16M4 12h16M4 18h16','bi-x-lg':'m6 6 12 12M18 6 6 18','bi-house-door-fill':'m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7','bi-bell':'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9M10 21h4','bi-box-arrow-right':'M13 3H4v18h9M9 12h12m-4-4 4 4-4 4','bi-person-circle':'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-2a8 8 0 0 1 16 0v2','bi-people-fill':'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2a7 7 0 0 1 14 0v2M17 4a4 4 0 0 1 0 7m1 3a6 6 0 0 1 4 6','bi-geo-alt':'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z','bi-search':'M15 15l6 6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z','bi-bag-check':'M5 8h14l2 13H3L5 8Zm3 0V6a4 4 0 0 1 8 0v2m-7 6 2 2 4-4','bi-fire':'M12 2c0 5-6 6-6 12a6 6 0 0 0 12 0c0-4-3-8-6-12Zm0 19c-3-2-3-5 0-8 3 3 3 6 0 8Z','bi-bicycle':'M7 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11 0a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM7 16l5-8 6 8M10 8h5','bi-shop-window':'M3 8l2-5h14l2 5M3 8v3a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V8H3m2 6v7h14v-7M10 21v-5h4v5','bi-journal-text':'M5 3h14v18H5zM8 7h8M8 11h8M8 15h5','bi-box-seam':'m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10','bi-arrow-left-right':'M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4','bi-receipt-cutoff':'M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm3 5h8m-8 4h8m-8 4h4','bi-book-half':'M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2V4Zm9 2v15','bi-headset':'M3 13v-2a9 9 0 0 1 18 0v5l-4 4h-5M3 12h4v5H3zM17 12h4v5h-4z','bi-gear-fill':'M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2m0-12-2 2m-8 8-2 2M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z','bi-info-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v6m0-10v1','bi-exclamation-circle':'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v6m0 3v1','cash':'M3 6h18v13H3zM3 11h18M7 15h3','sales':'M4 3h16v18H4zM8 7h8M8 11h8M8 15h4','reports':'M4 3v18h17M8 16v-5m5 5V7m5 9V4','bi-grid':'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'
 };
 function drawIcon(icon){const n='http://www.w3.org/2000/svg',s=document.createElementNS(n,'svg'),p=document.createElementNS(n,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('width','20');s.setAttribute('height','20');s.setAttribute('aria-hidden','true');s.setAttribute('class','v1-icon');p.setAttribute('d',iconPaths[icon]||iconPaths['bi-grid']);p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','1.7');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');s.append(p);return s;}
 const button=(id,label,icon)=>{const b=make('button',id);b.type='button';b.setAttribute('aria-label',label);if(icon)b.append(drawIcon(icon));return b;};
 toggle.append(drawIcon('bi-list'));
 const brand=button('msV1Home','Inicio del negocio activo');
 const logo=make('img');logo.src='/icons/icon.svg?v=4';logo.alt='';const title=make('span');title.textContent='MATTSYSTEM';brand.append(logo,title);toggle.after(brand);
 const bell=button('msV1Bell','Notificaciones','bi-bell');const badge=make('span');badge.hidden=true;bell.append(badge);$('#accountMenu')?.before(bell);
 const drawerHeader=make('div','msV1DrawerHeader');const avatar=make('span',null,'v1-drawer-avatar');avatar.setAttribute('aria-hidden','true');const ident=make('div',null,'v1-drawer-id');const name=make('strong'),business=make('small');ident.append(name,business);const close=button(null,'Cerrar menú','bi-x-lg');drawerHeader.append(avatar,ident,close);
 const drawer=make('nav','msV1DrawerNav');drawer.setAttribute('aria-label','Módulos del negocio');const footer=make('div','msV1DrawerFooter'),versionBox=make('div',null,'v1-interface'),versionLabel=make('span',null,'v1-interface-label');versionLabel.textContent='Versión de interfaz';
 const versions=make('div',null,'v1-versions');versions.setAttribute('role','group');versions.setAttribute('aria-label','Versión de interfaz');
 const versionKeys=['simple','intermediate','complete'],versionHints=['Esencial · tarea principal','Intermedia · accesos y resumen','Completa · todas las herramientas'];const versionHint=make('p',null,'v1-version-hint');versionHint.setAttribute('aria-live','polite');const versionButtons=versionKeys.map((key,i)=>{const b=button(null,'Versión '+(i+1));b.textContent='Versión '+(i+1);b.dataset.versionKey=key;b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>{const setting=$('#msExperienceSetting'),select=$('#msExperienceLevel');if(!enabled()||!available(setting)||!available(select)||!['admin','supervisor'].includes(window.PanaderiaAuth.user.role)||select.value===key)return;select.value=key;select.dispatchEvent(new Event('change',{bubbles:true}));if(body.dataset.msExperience===key){setOpen(false,true);if(home.classList.contains('active'))content.scrollTop=0;}else{select.value=body.dataset.msExperience||select.value;}schedule();});return b;});versions.append(...versionButtons);versionBox.append(versionLabel,versions,versionHint);
 const drawerEnd=make('div',null,'v1-drawer-end'),logout=button(null,'Salir','bi-box-arrow-right'),logoutText=make('span'),revision=make('small');logoutText.textContent='Salir';logout.append(logoutText);revision.textContent='MATTSYSTEM V1';drawerEnd.append(logout,revision);footer.append(versionBox,drawerEnd);side.prepend(drawerHeader,drawer,footer);
 const dock=make('nav','msV1Dock');dock.hidden=true;dock.setAttribute('aria-label','Accesos de uso diario');main.append(dock);
 const context=make('div','msV1Context');context.hidden=true;const branchIcon=make('i',null,'bi bi-geo-alt');branchIcon.setAttribute('aria-hidden','true');const branchText=make('span');const contextVersion=make('span',null,'v1-context-version');context.append(branchIcon,branchText,contextVersion);home.prepend(context);
 const attention=button('msV1Attention','Ver notificaciones','bi-exclamation-circle');attention.hidden=true;const attentionText=make('span'),attentionLink=make('span');attentionLink.textContent='Ver';attention.append(attentionText,attentionLink);home.prepend(attention);
 const enabled=()=>{const u=window.PanaderiaAuth?.user;return !!(u&&['admin','supervisor','employee'].includes(u.role)&&!u.isPlatformAdmin&&!u.is_platform_admin&&u.license?.valid===true&&body.hasAttribute('data-ms-client-session')&&!body.classList.contains('auth-locked')&&!body.classList.contains('platform-admin')&&!body.classList.contains('admin-support-mode'));};
 const available=el=>!!el&&!el.hidden&&!el.disabled&&!el.classList.contains('d-none')&&!el.classList.contains('disabled')&&el.getAttribute('aria-hidden')!=='true'&&el.getAttribute('aria-disabled')!=='true'&&!el.classList.contains('admin-only-menu');
 const labelOverrides={dashboard:'Inicio',modulos:'Herramientas',cocina:'Cocina',repartos:'Repartos',catalogo:'Mi catálogo online',reports:'Informes',info:'Mi suscripción','contacto-soporte':'Contactar a soporte','guia-uso':'Guía de uso'};
 const isGastro=()=>['restaurantes','cafeterias_bares'].includes(window.PanaderiaAuth?.user?.businessConfig?.industry);
 const agendaIndustries=new Set(['barberias_peluquerias','centros_estetica','empresas_servicios']);
 const workshopIndustries=new Set(['talleres_mecanicos','reparacion_celulares_computadoras']);
 function salesLabel(industry){return agendaIndustries.has(industry)?'Agenda y ventas':workshopIndustries.has(industry)?'Órdenes de trabajo y ventas':null;}
 const nativeRoutes={dashboard:'dashboard',movements:'movimientos',invoices:'notas',products:'productos',employees:'empleados',delivery:'pedidos'};
 const groups=[['Principal',['dashboard','notificaciones']],['Ventas y pedidos',['sales','cash','pedidos','carta','cocina','repartos','catalogo','delivery','waiter','bar','sector','reservations','appointments','orders']],['Productos e inventario',['productos','products','inventory','recipes','production','waste','scanner']],['Compras y contactos',['purchases','suppliers','customers']],['Finanzas',['movimientos','notas','receivables','reports','expenses','commissions']],['Negocio y equipo',['empleados','employees','branches','users','configuracion','info','modulos']],['Cuenta y ayuda',['account','guia-uso','contacto-soporte','search']]];

 const extraAdmin=new Set(['erp','admin-inicio','administracion','salud-sistema','actividad','seguridad','reportes-globales','accesos-rapidos','novedades']);
 const modePages={cashier:['pedidos','carta','modulos','notificaciones','info'],kitchen:['cocina','notificaciones','info'],dispatch:['repartos','notificaciones','info']};
 function actual(){
  if(!enabled())return [];
  const mode=body.dataset.msOwnerWorkMode, items=new Map();
  for(const link of $$('.nav-link[data-page-link],.ms-eight-module[data-client-module]',nav)){
   if(!available(link))continue;
   const page=link.dataset.pageLink,key=page||link.dataset.clientModule;
   if(!key||key.startsWith('admin-')||extraAdmin.has(key))continue;
   // These are existing gastronomic-only routes. Non-gastronomic order modules keep their own keys.
   if(!isGastro()&&['cocina','repartos','carta','bar','waiter'].includes(key))continue;
   if(mode&&(page?!modePages[mode]?.includes(page):!(mode==='cashier'&&['cash','sales'].includes(key))))continue;
   if(!page){const card=$$('.licensed-module-card[data-module-key]',document).find(x=>x.dataset.moduleKey===key);if(!card||card.disabled||card.getAttribute('aria-disabled')==='true'||card.getAttribute('aria-hidden')==='true')continue; /* Search-hidden licensed cards remain available. */}
   // Active delivery service may be disabled; retain a real dispatch route if the existing system allows pending deliveries.
   const industry=window.PanaderiaAuth?.user?.businessConfig?.industry;
   const sectorLabel=(key==='sales'&&salesLabel(industry))||(industry==='panaderias'?{pedidos:'Encargos y retiros',delivery:'Encargos y retiros',production:'Producción'}[key]:/barber|peluquer|estetic|servicio|taller|reparacion/i.test(industry||'')&&key==='cash'?'Caja y cobros':null);
   const label=(isGastro()?{sales:'Ventas',cash:'Caja',pedidos:'Caja de pedidos',productos:'Platos y disponibilidad',inventory:'Inventario',recipes:'Recetas',production:'Producción',purchases:'Compras',suppliers:'Proveedores',customers:'Clientes',branches:'Sucursales',movimientos:'Movimientos (ingresos y gastos)'}[key]:sectorLabel)||labelOverrides[key]||link.querySelector('span')?.textContent?.trim()||link.textContent.trim();
   const icon=[...(link.querySelector('i')?.classList||[])].find(x=>x.startsWith('bi-'))||'bi-grid';
   const current=page?link.classList.contains('active')||link.getAttribute('aria-current')==='page':!!$('.licensed-module-card.is-current[data-module-key="'+CSS.escape(key)+'"]');
   items.set(key,{key,label,icon,link,active:current});
  }
  for(const card of $$('.licensed-module-card[data-module-key]',document)){
   const key=card.dataset.moduleKey;if(!key||!available(nav.querySelector('[data-page-link=modulos]'))||items.has(key)||items.has(nativeRoutes[key])||nav.querySelector('[data-client-module="'+CSS.escape(key)+'"]')||card.disabled||card.getAttribute('aria-disabled')==='true'||card.getAttribute('aria-hidden')==='true')continue;
   if(mode&&!(mode==='cashier'&&['cash','sales'].includes(key)))continue;
   const label=(key==='sales'&&salesLabel(window.PanaderiaAuth?.user?.businessConfig?.industry))||(isGastro()?{sales:'Ventas',cash:'Caja',inventory:'Inventario',recipes:'Recetas',production:'Producción',purchases:'Compras',suppliers:'Proveedores',customers:'Clientes',branches:'Sucursales'}[key]:null)||card.querySelector('strong')?.textContent?.trim()||card.textContent.trim();
   const icon=[...(card.querySelector('i')?.classList||[])].find(x=>x.startsWith('bi-'))||'bi-grid';
   items.set(key,{key,label,icon,link:card,active:card.classList.contains('is-current')});
  }
  for(const [alias,native] of Object.entries(nativeRoutes)){if(alias!==native&&items.has(native)&&items.has(alias))items.delete(alias);}
  if([...items.values()].some(x=>x.active&&(x.link.dataset.clientModule||x.link.dataset.moduleKey))&&items.has('modulos'))items.get('modulos').active=false;
  const account=$('#accountMenuToggle'),search=$('#msOwnerSearch'),toolbar=$('#msOwnerToolbar');
  if(available(account))items.set('account',{key:'account',label:'Mi cuenta',icon:'bi-person-circle',link:account,active:false});
  if(available(search)&&available(toolbar))items.set('search',{key:'search',label:'Buscar apartados',icon:'bi-search',link:search,active:false});
  return [...items.values()];
 }
 const shortLabel=(x)=>{const u=window.PanaderiaAuth?.user,industry=u?.businessConfig?.industry||'';
  // Sales already hosts the sector-work agenda and job board. These are shortcuts to Sales, not new modules.
  if(x.key==='sales'){if(workshopIndustries.has(industry))return 'Órdenes';if(agendaIndustries.has(industry))return 'Agenda';}
  if(industry==='panaderias'&&['pedidos','delivery'].includes(x.key))return 'Encargos';
  if(/barber|peluquer|estetic|servicio|taller|reparacion/i.test(industry)&&x.key==='cash')return 'Cobros';
  return ({pedidos:'Pedidos',productos:'Stock',movimientos:'Movimientos',notificaciones:'Alertas',modulos:'Módulos',configuracion:'Ajustes',receivables:'Cobros',catalogo:'Catálogo',inventory:'Inventario',cash:'Caja',sales:'Ventas',production:'Producir'}[x.key]||x.label.split(' y ')[0]);};
 function daily(items){
  const industry=window.PanaderiaAuth?.user?.businessConfig?.industry||'',match=(rx)=>items.filter(x=>rx.test(x.label)).map(x=>x.key);
  const gastro=['restaurantes','cafeterias_bares'].includes(industry),bakery=/panader/i.test(industry),services=/barber|peluquer|estetic|servicio|taller|reparacion/i.test(industry),workshop=/taller|reparacion/i.test(industry);
  const tasks=gastro?['pedidos','cash',...match(/mesero/i),'cocina','repartos','carta','sales']:bakery?['production',...match(/encargo|retiro/i),'pedidos','delivery','sales','cash','inventory','productos']:workshop?[...match(/orden.*trabajo|taller/i),'sales','cash','customers','inventory']:services?[...match(/agenda|cita|turno/i),'sales','cash','receivables','customers','notas']:['sales','cash','inventory','productos','pedidos','movimientos','notas'];
  const order=['dashboard',...tasks,...items.filter(x=>groups[1][1].includes(x.key)||groups[2][1].includes(x.key)).map(x=>x.key)];
  return [...new Set(order)].map(key=>items.find(x=>x.key===key)).filter(Boolean).slice(0,5);
 }
 const isOpen=()=>side.classList.contains('open');
 function syncToggle(){if(!enabled())return;toggle.setAttribute('aria-controls','sidebar');toggle.setAttribute('aria-expanded',String(isOpen()));toggle.setAttribute('aria-label',tr(isOpen()?'Cerrar menú':'Abrir menú'));}
 let drawerOwnsInert=false;
 function syncDrawerAccessibility(){
  const open=enabled()&&isOpen();
  if(open){
   side.setAttribute('role','dialog');side.setAttribute('aria-modal','true');side.setAttribute('aria-label',tr('Menú del negocio'));
   if(!main.inert){main.inert=true;drawerOwnsInert=true;}
  }else{
   side.removeAttribute('role');side.removeAttribute('aria-modal');side.removeAttribute('aria-label');
   if(drawerOwnsInert){main.inert=false;drawerOwnsInert=false;}
  }
 }
 function setOpen(open,returnFocus=false){
  if(!enabled()&&open)return;
  side.classList.toggle('open',open);backdrop.classList.toggle('show',open);syncToggle();syncDrawerAccessibility();
  if(open)close.focus({preventScroll:true});else if(returnFocus)toggle.focus({preventScroll:true});
 }
 function modalActive(){return !!$('.modal.show,dialog[open],#accountMenuPanel:not([hidden])');}
 function go(key){
  const target=actual().find(x=>x.key===key);
  if(!target)return;
  // The original link is the single navigation path, including its existing permission and draft guards.
  if(key==='account'||key==='search'){setOpen(false);target.link.click();return;}
  if(key==='dashboard'&&home.classList.contains('active')){content.scrollTo({top:0,behavior:'auto'});setOpen(false,true);return;}
  if(target.active){setOpen(false,true);return;}
  if(window.MattsystemClientNavigationGuard?.()===false)return;
  setOpen(false);if(target.link.dataset.moduleKey){const entry=nav.querySelector('[data-page-link=modulos]');if(available(entry))entry.click();if($('#page-modulos')?.classList.contains('active')){if(typeof window.MattsystemOpenLicensedModule==='function')window.MattsystemOpenLicensedModule(target.key);else target.link.click();}}else target.link.click();content.scrollTop=0;
 }
 function navButton(item,short=false){const b=button(null,tr(short?shortLabel(item):item.label),({cash:'cash',sales:'sales',reports:'reports',inventory:'bi-box-seam',production:'bi-box-seam',recipes:'bi-journal-text',purchases:'bi-bag-check',suppliers:'bi-person-circle',customers:'bi-person-circle',branches:'bi-shop-window',receivables:'cash'}[item.key]||item.icon));b.dataset.msV1Key=item.key;const text=make('span');text.textContent=tr(short?shortLabel(item):item.label);b.append(text);if(!short&&item.key==='notificaciones'){const c=make('span',null,'v1-nav-count');c.hidden=true;b.append(c);}if(item.active)b.setAttribute('aria-current','page');b.addEventListener('click',()=>go(item.key));return b;}
 let signature='',queued=false,actor='',homeLevel='';
 function syncHomeLevel(level){
  const today=$('#msEasyToday'),period=$('#msClientPeriodFilter');
  if(today){
   let wrap=today.parentElement;
   if(!wrap.hasAttribute('data-v1-today-details')){
    wrap=make('details',null,'ms-experience-details');wrap.dataset.v1TodayDetails='';
    const summary=make('summary');summary.textContent='Mi negocio hoy';wrap.append(summary);today.before(wrap);wrap.append(today);
   }
   if(wrap.dataset.level!==level){wrap.dataset.level=level;wrap.open=level!=='simple';wrap.classList.toggle('ms-experience-expanded',level!=='simple');}
  }
  if(homeLevel!==level){homeLevel=level;if(period)period.open=level==='complete';}
 }
 function clearHomeLevel(){
  const wrap=$('[data-v1-today-details]');if(wrap){const today=$('#msEasyToday');if(today)wrap.before(today);wrap.remove();}homeLevel='';
 }

 function sync(){
  queued=false;
  if(!enabled()){
   if(body.hasAttribute('data-ms-v1-shell')){setOpen(false);delete body.dataset.msV1Shell;delete body.dataset.msV1Keyboard;const exp=$('#msExperienceLevel'),label=$('#msExperienceSetting span');if(label?.lastChild?.nodeType===3)label.lastChild.textContent=' Nivel de experiencia';if(exp)for(const [i,opt] of Array.from(exp.options).entries())if(versionKeys.includes(opt.value))opt.textContent=['Simple · Esencial','Intermedio · Más herramientas','Completo · Todo lo habilitado'][i];body.style.removeProperty('--ms-v1-height');}
   clearHomeLevel();dock.hidden=true;context.hidden=true;attention.hidden=true;bell.hidden=true;drawer.replaceChildren();dock.replaceChildren();signature='';actor='';return;
  }
  const u=window.PanaderiaAuth.user,key=JSON.stringify([u.id,u.businessId,u.role,body.dataset.msOwnerWorkMode||'']);
  if(actor!==key){setOpen(false);actor=key;signature='';homeLevel='';}
  body.dataset.msV1Shell='';
  const items=actual(), shortcuts=daily(items);
  for(const icon of $$('#msClientDailyActions .ms-daily-action>i')){
   const iconName=[...icon.classList].find(x=>x.startsWith('bi-'));
   const aliases={'bi-cart':'sales','bi-cart3':'sales','bi-cash-stack':'cash','bi-boxes':'bi-box-seam','bi-box':'bi-box-seam','bi-bag':'bi-bag-check','bi-calendar-check':'bi-calendar-event','bi-calendar3':'bi-calendar-event','bi-calendar':'bi-calendar-event','bi-cash-coin':'cash','bi-wallet2':'cash','bi-people':'bi-people-fill','bi-bar-chart':'reports','bi-book':'bi-book-half','bi-gear':'bi-gear-fill','bi-receipt':'bi-receipt-cutoff','bi-plus-circle':'bi-plus-circle','bi-dash-circle':'bi-dash-circle','bi-truck':'bi-bicycle'};
   icon.replaceWith(drawIcon(aliases[iconName]||iconName));
  }
  // Only remove duplicate shortcuts when the same authorized destination exists in the drawer.
  const tabs=$('#erpTabs');if(tabs){const list=$$('[data-erp-tab]',tabs);for(const tab of list){const key=tab.dataset.erpTab;tab.toggleAttribute('data-v1-duplicate',items.some(i=>i.key===key||(key==='products'&&i.key==='productos')||(key==='delivery'&&i.key==='pedidos')));}tabs.toggleAttribute('data-v1-all-duplicated',list.length>0&&list.every(t=>t.hasAttribute('data-v1-duplicate')));}
  const sig=JSON.stringify([uiLang,items.map(({key,label,icon,active})=>[key,label,icon,active]),shortcuts.map(x=>[x.key,shortLabel(x)])]);
  if(signature!==sig){
   signature=sig;const known=new Set(groups.flatMap(g=>g[1]));
   const sections=groups.map(([label,keys])=>[label,keys.map(k=>items.find(x=>x.key===k)).filter(Boolean)]);
   const others=items.filter(x=>!known.has(x.key));if(others.length)sections.splice(sections.length-1,0,['Otros módulos',others]);
   const focusedKey=drawer.contains(document.activeElement)?document.activeElement.dataset.msV1Key:null;
   drawer.replaceChildren();for(const [label,entries] of sections){if(!entries.length)continue;const section=make('section'),heading=make('h2');heading.textContent=tr(label);section.append(heading,...entries.map(x=>navButton(x)));drawer.append(section);}
   if(focusedKey&&isOpen()){const restored=$$('[data-ms-v1-key]',drawer).find(el=>el.dataset.msV1Key===focusedKey);(restored||close).focus({preventScroll:true});}
   dock.replaceChildren(...shortcuts.map(x=>navButton(x,true)));dock.hidden=!shortcuts.length;
  }
  const safeHome=items.find(x=>x.key==='dashboard')||shortcuts[0]||items.find(x=>!['account','search'].includes(x.key));brand.disabled=!safeHome;brand.setAttribute('aria-label',safeHome?'Ir a '+safeHome.label+' del negocio activo':'MATTSYSTEM');
  const userName=String(u.name||'Mi cuenta');avatar.textContent=userName.trim().split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()||'').join('')||'M';
  $('#accountMenuToggle .avatar')?.setAttribute('data-v1-initials',avatar.textContent);
  const businessName=$('#readinessBusinessTitle')?.textContent?.trim()||u.businessName||'Mi negocio';
  const roles={admin:'Dueño',supervisor:'Supervisor',employee:'Empleado'},industryLabel=isGastro()?'Gastronomía':String(u.businessConfig?.industry||'').replace(/_/g,' ');
  business.textContent=[businessName,roles[u.role]||u.role].filter(Boolean).join(' · ');
  const setting=$('#msExperienceSetting'),experience=$('#msExperienceLevel');
  if(setting&&experience){const label=setting.querySelector('span');if(label&&label.lastChild?.nodeType===3)label.lastChild.textContent=' Versión de interfaz';for(const [i,opt] of Array.from(experience.options).entries())if(versionKeys.includes(opt.value)&&opt.textContent!=='Versión '+(i+1))opt.textContent='Versión '+(i+1);}
  for(const id of ['msDashboardExperienceLabel','msOpsExperienceLabel']){const label=document.getElementById(id),index=versionKeys.indexOf(experience?.value);if(label&&!label.hidden&&index>=0)label.textContent='Versión '+(index+1);}
  versionBox.hidden=!available(setting)||!['admin','supervisor'].includes(u.role)||!experience;
  const appliedLevel=body.dataset.msExperience||experience?.value,index=versionKeys.indexOf(appliedLevel);
  syncHomeLevel(appliedLevel);
  for(const b of versionButtons){b.disabled=versionBox.hidden||!available(experience);b.setAttribute('aria-pressed',String(appliedLevel===b.dataset.versionKey));}
  const pending=$('#msExperienceLevelHint')?.textContent||'';
  versionHint.textContent=experience?.disabled?'Sincronizando preferencia…':/pendiente de sincronizar|guardado en este dispositivo/i.test(pending)?'Guardado en este dispositivo · pendiente de sincronizar':versionHints[index]||'Elegí tu versión de interfaz';
  contextVersion.textContent=index>=0?'Versión '+(index+1):'';
  logout.hidden=!available($('#logoutTopButton'));

  const select=$('#erpBranchSelect'),option=select?.selectedOptions?.[0];
  const branch=window.MattsystemClientBranchLabel?.()||(option&&select.value&&select.value!=='all'?option.textContent.trim():'');
  name.textContent=branch||businessName;
  business.textContent=[branch&&businessName!==branch?businessName:industryLabel,roles[u.role]||u.role].filter(Boolean).join(' · ');
  context.hidden=!branch;branchText.textContent=branch?'Sucursal activa: '+branch:'';
  bell.hidden=!items.some(x=>x.key==='notificaciones');const countEl=$('#notificationNavCount'),count=!bell.hidden&&countEl&&!countEl.hidden&&!countEl.classList.contains('d-none')?Number(countEl.textContent)||0:0;
  const navBadge=$('#msV1DrawerNav [data-ms-v1-key="notificaciones"] .v1-nav-count');if(navBadge){navBadge.hidden=count<=0;navBadge.textContent=count>99?'99+':String(count);}
  badge.hidden=count<=0;badge.textContent=count>99?'99+':String(count);bell.setAttribute('aria-label',count?'Notificaciones sin leer: '+count:'Notificaciones');
  attention.hidden=count<=0;attentionText.textContent=count===1?'1 notificación sin leer':count+' notificaciones sin leer';
  const panel=$('#licensedModulePanel');if(panel&&!panel.hidden&&panel.classList.contains('licensed-module-modal-open')){panel.removeAttribute('aria-modal');panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','licensedModuleTitle');}
  if(panel&&!panel.hidden&&panel.classList.contains('licensed-module-modal-open')&&items.some(i=>i.key==='sales'&&i.active)){
   const heading=$('#licensedModuleTitle'),sector=salesLabel(u.businessConfig?.industry);
   if(heading&&sector&&heading.textContent!==sector)heading.textContent=sector;
  }
  translateSurface(close);translateSurface(footer);dock.setAttribute('aria-label',tr('Accesos de uso diario'));drawer.setAttribute('aria-label',tr('Módulos del negocio'));translateSurface($('#accountMenuPanel'));translateSurface($('#accountMenuToggle'));syncToggle();syncDrawerAccessibility();viewport();
 }
 function schedule(){if(!queued){queued=true;requestAnimationFrame(sync);}}
 brand.addEventListener('click',()=>{const items=actual(),target=items.find(x=>x.key==='dashboard')||daily(items)[0]||items.find(x=>!['account','search'].includes(x.key));if(target)go(target.key);});
 bell.addEventListener('click',()=>go('notificaciones'));attention.addEventListener('click',()=>go('notificaciones'));close.addEventListener('click',()=>setOpen(false,true));logout.addEventListener('click',()=>{if(enabled()&&available($('#logoutTopButton'))&&window.MattsystemClientNavigationGuard?.()!==false){setOpen(false);$('#logoutTopButton').click();}});
 document.addEventListener('click',e=>{
  if(enabled()&&e.target.closest('#closeLicensedModule')&&window.MattsystemClientNavigationGuard?.()===false){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 document.addEventListener('click',e=>{if(enabled()&&e.target.closest('#menuToggle')){e.preventDefault();e.stopImmediatePropagation();if(!modalActive())setOpen(!isOpen(),true);}},true);
 backdrop.addEventListener('click',()=>{if(enabled())setOpen(false,true);});
 document.addEventListener('keydown',e=>{
  if(!enabled())return;
  if(!isOpen()){
   if(e.key==='Escape'&&!modalActive()&&$('#licensedModulePanel:not([hidden]).licensed-module-modal-open')&&window.MattsystemClientNavigationGuard?.()===false){e.preventDefault();e.stopImmediatePropagation();}
   return;
  }
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();setOpen(false,true);return;}
  if(e.key!=='Tab')return;
  const focusable=$$('button:not(:disabled)',side).filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility==='visible');
  if(!focusable.length){e.preventDefault();return;}
  const first=focusable[0],last=focusable.at(-1),active=document.activeElement;
  if(e.shiftKey&&(active===first||!side.contains(active))){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&(active===last||!side.contains(active))){e.preventDefault();first.focus();}
 },true);
 // Touch navigation: leave the OS edge alone, accept a deliberate horizontal drag from the left half.
 const gestureBlocked='input,textarea,select,[contenteditable],[role=slider],[role=spinbutton],[role=combobox],.carousel,[data-carousel],.table-responsive,[data-no-swipe],dialog,.modal';
 let gesture=null,swipedUntil=0,swipedTarget=null;
 function horizontalScroller(el){for(let p=el;p&&p!==content&&p!==side;p=p.parentElement){const x=getComputedStyle(p).overflowX;if(/auto|scroll/.test(x)&&p.scrollWidth>p.clientWidth+3)return true;}return false;}
 document.addEventListener('click',e=>{
  if(!enabled()||performance.now()>=swipedUntil||!(e.target instanceof Element))return;
  const action=e.target.closest('button,a,[role=button]');if(action&&swipedTarget===action){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 document.addEventListener('touchstart',e=>{
  gesture=null;if(!enabled()||modalActive()||e.touches.length!==1||!(e.target instanceof Element)||horizontalScroller(e.target)||e.target.closest(gestureBlocked))return;
  // Pinch zoom and a focused editor must never trigger navigation.
  if(window.visualViewport&&window.visualViewport.scale!==1)return;
  if(document.activeElement?.matches('input:not([type=button]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]'))return;
  const t=e.touches[0],open=isOpen(),edge=Math.min(240,innerWidth*.55);
  if(open?!side.contains(e.target):!(t.clientX>=18&&t.clientX<=edge&&content.contains(e.target)))return;
  gesture={id:t.identifier,x:t.clientX,y:t.clientY,open,time:performance.now(),locked:false,target:e.target.closest('button,a,[role=button]')};
 },{capture:true,passive:true});
 document.addEventListener('touchmove',e=>{
  const g=gesture;if(!g)return;
  if(e.touches.length!==1||!enabled()||modalActive()||isOpen()!==g.open){gesture=null;return;}
  const t=e.touches[0];if(t.identifier!==g.id){gesture=null;return;}
  const dx=t.clientX-g.x,dy=t.clientY-g.y,directed=g.open?-dx:dx;
  if(!g.locked){
   if(Math.abs(dy)>15&&Math.abs(dy)>=Math.abs(dx)*.8||directed < -14){gesture=null;return;}
   if(directed>=18&&directed>=Math.abs(dy)*1.55)g.locked=true;
  }
  // Only a confirmed horizontal drawer gesture cancels the default touch behavior.
  if(g.locked&&e.cancelable)e.preventDefault();
 },{capture:true,passive:false});
 document.addEventListener('touchcancel',()=>{gesture=null;},{capture:true,passive:true});
 document.addEventListener('touchend',e=>{
  const g=gesture;gesture=null;if(!g||!enabled()||modalActive()||isOpen()!==g.open)return;
  const t=Array.from(e.changedTouches).find(t=>t.identifier===g.id);if(!t)return;
  const dx=t.clientX-g.x,dy=t.clientY-g.y,directed=g.open?-dx:dx;
  if(!g.locked||performance.now()-g.time>1600||directed<56||directed<1.4*Math.abs(dy))return;
  if(e.cancelable)e.preventDefault();
  swipedUntil=performance.now()+400;swipedTarget=g.target;setOpen(!g.open,true);
 },{capture:true,passive:false});
 let baseline=0;
 function viewport(){
  if(!enabled())return;const vv=window.visualViewport;
  if(!vv||vv.scale!==1){body.style.removeProperty('--ms-v1-height');return;}
  const h=Math.round(vv.height);if(h>0)body.style.setProperty('--ms-v1-height',h+'px');
  const edit=document.activeElement?.matches('input:not([type=button]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]');
  if(!edit)baseline=h;
  const keyboard=!!edit&&baseline>h+100;body.toggleAttribute('data-ms-v1-keyboard',keyboard);
  if(keyboard&&content.contains(document.activeElement)){const box=document.activeElement.getBoundingClientRect(),area=content.getBoundingClientRect();if(box.bottom>area.bottom-12||box.top<area.top)document.activeElement.scrollIntoView({block:'nearest',inline:'nearest'});}
 }
 window.visualViewport?.addEventListener('resize',viewport);window.addEventListener('resize',viewport);document.addEventListener('focusin',()=>{if(enabled())requestAnimationFrame(viewport);});document.addEventListener('focusout',()=>requestAnimationFrame(viewport));
 new MutationObserver(schedule).observe(nav,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden','aria-hidden','aria-disabled','disabled','aria-current']});
 new MutationObserver(()=>{syncToggle();if(enabled())syncDrawerAccessibility();}).observe(side,{attributes:true,attributeFilter:['class']});
 new MutationObserver(schedule).observe(body,{attributes:true,attributeFilter:['class','data-ms-client-session','data-ms-owner-work-mode','data-ms-experience']});
 const grid=$('#licensedModulesGrid');if(grid)new MutationObserver(schedule).observe(grid,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden','disabled','aria-hidden']});
 for(const el of [$('#msExperienceSetting'),$('#msExperienceLevel'),$('#logoutTopButton')])if(el)new MutationObserver(schedule).observe(el,{attributes:true,attributeFilter:['hidden','disabled','aria-hidden','class']});
 const modulePanel=$('#licensedModulePanel');if(modulePanel)new MutationObserver(schedule).observe(modulePanel,{attributes:true,attributeFilter:['class','hidden']});
 const identity=$('#readinessBusinessTitle');if(identity)new MutationObserver(schedule).observe(identity,{childList:true,characterData:true,subtree:true});
 document.addEventListener('change',e=>{if(e.target.id==='erpBranchSelect')schedule();});
 for(const event of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','panaderia:business-addons-ready','panaderia:branch-changed','mattsystem:erp-module-changed','mattsystem:client-branch-ready','mattsystem:experience-changed','mattsystem:language-changed'])window.addEventListener(event,schedule);
 Promise.resolve(window.PanaderiaAuthReady).then(schedule,schedule);schedule();
})();
