# Import upstream — notte 19

Status: current
Owner: docs/reviews/

Attività e prove: **12 dicembre 2026**, Europe/Rome. Il nome 2026-12-23 è quello
richiesto per la consegna nella sequenza, non la data delle prove; i file di
misura portano la data reale. Partenza da main aggiornata **31e4c9322e**, che
include già #578, #580 e anche la correzione #579 `52a05a34f0`. #579 è quindi
unita esternamente prima dell'avvio, diversamente dal prerequisito iniziale.
Durante il lavoro anche #581 viene unita esternamente (15:47:15 UTC); la main
finale è **7707e7b6d2**. Nessuna unione eseguita da questa chat e nessun ramo
delle PR preesistenti modificato.

Letti AGENTS.md, fattibilità con sezioni notte 18, tutte le venti righe del JSON
preflight, rapporto notte 18 dal suo ramo e README LSP. Il file locale
`src/tools/os/fs/lsp/AGENTS.md` non esiste su main: si applicano le istruzioni
root e `src/tools/AGENTS.md`, lette. Per gli script lette anche istruzioni e guida
del modulo.

## A — #1905 Windows

**Eseguita**, host Windows reale senza elevazione: A1 **praticabile** su questo
host. Il Node risolto resta quello installato; niente copia o ACE di sistema.
Venti avvii fuori AppContainer e venti dentro restituiscono esattamente `ok`.
Ogni token confinato attesta TokenIsAppContainer e zero capability prima del
resume, dopo assegnazione a job kill-on-close.

Venti letture reali del file ordinario, dello script typescript-language-server
e del modulo TypeScript riescono dopo ACE RX solo per il SID del profilo ai
rispettivi tre percorsi scelti. Venti sentinel del progetto fratello e della
home reale restano illeggibili; nessun contenuto viene restituito. Tutti i 158
descrittori utente selezionati tornano byte-identici 20/20; Node e la cartella
restano byte-identici. Quaranta profili rimossi e zero processi attivi per job.

Il proprietario di Node e della cartella è **S-1-5-18 / SYSTEM**. Nelle ACE
immediate mancano **S-1-15-2-1** e **S-1-15-2-2**: il successo di esecuzione non
viene attribuito alla loro presenza. Descrittori testuali registrati:

```text
node.exe: O:SYG:SYD:(A;ID;0x1200a9;;;BU)(A;ID;0x1200a9;;;AU)(A;ID;FA;;;BA)(A;ID;FA;;;SY)
nodejs/: O:SYG:SYD:P(A;OICI;0x1200a9;;;AU)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)
```

Percorsi dei pacchetti anonimizzati nelle evidenze pubblicabili; i descrittori
binari restano locali e sono vincolati tramite SHA-256. [#583](https://github.com/Edo771977/Atomic-Agent/pull/583) è una proposta
**[doc/test] direttamente su main**. Due revisioni automatiche hanno inizialmente
rifiutato il push dei descrittori come payload sensibile; il proprietario ha poi
autorizzato esplicitamente SDDL/proprietari/ACE dei due percorsi su GitHub
Edo771977/Atomic-Agent. Solo dopo tale risposta è stato pubblicato. Non è stato
aggirato il blocco cambiando strumento. I percorsi personali sono anonimizzati e
i binari ACL sostituiti da digest.
[Studio e misure della PR](https://github.com/Edo771977/Atomic-Agent/blob/be6bcfd0e251f1f71e2bf2a525500e66dc6eee51/docs/plans/windows-appcontainer-runtime-2026-12-12.md).

A2 **eseguita esplorativa, non stabile**: prima serie, 20/20 controlli initialize,
hover e shutdown, diagnostica modificata **0/20**; 20/20 probe confinati scaduti
senza risultato. Ripetizione con risposta workspace/configuration corretta:
initialize 20/20, hover/shutdown 19/20, diagnostica 0/20; confinati 19 timeout e
un exit 1 senza risultato. Tutti i fallimenti sono conservati. Nel repeat i 162
descrittori utente tornano byte-identici 20/20 e tutti i 40 profili sono rimossi;
i job riportano zero processi attivi. Nessun risultato mancante vale come sentinel
bloccato o successo di LSP. Le serie e l'esplorazione renderer si sovrappongono:
non sono un benchmark di latenza e nessuna causa del fallimento viene attribuita.

Si applica il **fallback doc/test** richiesto: nessun codice/opzione di produzione.
**Non eseguiti**: opzione default-off e relativi fallback/warning/rifiuto tool,
journal delle ACE prima dell'applicazione e recovery dopo crash, normal/error/
cancel/crash di produzione, matrice 20-fold spazi/Unicode/8.3/non-C/vero symlink,
identity replacement e ciclo LSP corretto completo. La fixture ordinaria ha
spazi/Unicode; non sostituisce la matrice. Node copiato resta un'opzione futura
da decidere. Raccomandazione: **continuare**, stima residua **2–3 notti**, prima
rendendo valido il positivo protocollo e poi studiando child launch/IPC e recovery.

## B — renderer #2047 Windows

[#582](https://github.com/Edo771977/Atomic-Agent/pull/582), **[doc/test]**, base
main diretta. **Eseguita**: venti Chromium nativi diretti senza capability, senza
internetClient e privateNetworkClientAndServer, contro venti controlli unconfined.
Controlli: JPEG e spy positivi 20/20 (2 TCP e 2 HTTP/giro). Confinati: spawn
20/20 ma exit **0x80000003** e **nessun JPEG 20/20**, zero TCP/HTTP. Il rendering
fallito impedisce di chiamarlo successo di isolamento. Causa non attribuita.
Ogni job è vuoto e ogni profilo rimosso; root ACE rimossa byte-identicamente.

Una catena Node/CDP esplorativa è **eseguita** separatamente venti volte per modo:
positivi JPEG/spia 20/20, confinati 20 timeout senza risultato completo. Non
certifica che Chromium sia stato raggiunto in quel ramo. **Non eseguiti**:
LAN/Internet, DNS, IPv6/trasporti alternativi, confronto visuale dei pixel e backend
produzione. Lo spia è loopback-only. JPEG verificato per magic/EOI e lunghezza;
non è una certificazione del contenuto visuale. Nessun codice di produzione.

[Misure e riproduzione della PR](https://github.com/Edo771977/Atomic-Agent/blob/7c9d0fda9f6eef183e92daf7b50c30bef21feabf/docs/plans/windows-renderer-appcontainer-2026-12-12.md).
Raccomandazione: **continuare la fattibilità**, stima residua **2–4 notti dopo
l'indagine #1905**, per causa del crash, avvio nativo valido e matrice rete più
ampia. Chiudere con il limite resta una scelta del proprietario, non un requisito
soddisfatto dalle misure presenti.

## PR, CI reale e ordine

Lettura reale **2026-12-12 15:54:00 UTC**:

| PR | Livello / base | CI osservata |
|---|---|---|
| [#582](https://github.com/Edo771977/Atomic-Agent/pull/582) | [doc/test], main | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48993641916): **in_progress**; [LSP read isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48993641919): **success** |
| [#583](https://github.com/Edo771977/Atomic-Agent/pull/583) | [doc/test], main | [LSP read isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48994136071): **in_progress**; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48994136016): **in_progress** |

#437 resta aperta e intatta, livello non etichettato nel titolo storico; revisione
prudenziale suggerita [sicurezza], fuori dalla sequenza. Sua CI: Test **failure**,
TUI/Self-host/Bubblewrap **success**. #579 e #581 sono unioni esterne già osservate,
non proposte aperte da modificare. La snapshot di #581 alle 15:41:38 UTC aveva
Test in_progress e gli altri tre workflow success; è una lettura storica.

Ordine proposto: **#583 (A) → #582 (B) → rapporto C**, indipendenti e senza PR
impilate. In corso non significa passato. Il rapporto stesso è una PR **[doc/test]
su main**, sotto 1200 righe; la CI dopo il suo push andrà nella descrizione per
evitare un riferimento circolare all'hash.

## Gate e onestà delle prove

Controlli CLI **eseguiti**; test del valutatore **simulati**. Test-first: il modulo
manca su main e la suite è rossa; il controllo aggiuntivo A dà 11 passati/2 falliti
prima della correzione. Finali: A **13/0/0** e B **11/0/0**. Con tutta src/prompt:
A **480/0/0**, B **478/0/0**. I nuovi test di default non lanciano processi reali;
i runner nativi richiedono ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1. Ogni nuova
serie nativa è ripetuta venti volte; nessun timeout/assert allentato. I preliminari
falliti non sono nascosti: ambiente minimo (errore 203), parametro di modalità
sbagliato (token non confinato), sintassi della prima bozza renderer corretta prima
della serie finale. Nessuno è un difetto di produzione attribuito a main.

A/B: lint, imports:check, typecheck:tests, docs:check e tipi degli script verdi;
**659 debiti invariati**, nessun nuovo errore. Un primo gate A si interrompe con
OutOfMemory di PowerShell; un primo lint B segnala TS6053 su file presenti. Ripetuti
separatamente e verdi. Nessuna causa attribuita o riproduzione identica su main
asserita. Nessun test saltato/disattivato/quarantinato; W10.2 e sandbox-git-integration
non modificati. Mutazioni **0 introdotte**, tutte PR doc/test. Suite Vitest completa
locale **non eseguita**, basi main dirette; nessun risultato CI in corso è verde.
C: lint/imports:check/typecheck:tests/docs:check e tipi degli script **verdi**,
intera src/prompt **467/0/0**. merge-tree --write-tree è verificato su tutte le
sei coppie fra main e le tre proposte, prima del push; nessun conflitto.
Diff A **634** aggiunte, B **322**; C sotto 1200 righe, UTF-8 senza mojibake,
whitespace pulito e autore noreply per ogni commit. Nessun identificativo di modello
nei nuovi commit o trailer.

Scansione **eseguita** dei sentinel concreti negli artefatti locali generati:
**53 file, 3286956 byte, zero occorrenze**. Non sono scansionate cronologie personali
o route mai esercitate.

L'audit finale nativo **eseguito alle 15:50:28 UTC** trova **zero** processi e
profili dei prefissi propri AtomicStudy/AtomicRenderer. Il controllo è limitato
alle fixture della consegna; non è un censimento dei processi personali.

## Upstream e ledger

upstream:status **eseguito prima e dopo** fetch reale, fork misurato `31e4c9322e`,
upstream **898d119caf**, **1034** commit: **119 identical / 21 presente / 66 pulito /
828 conflitto**, invariati; **zero nuovi commit da classificare**. La lettura
aggiuntiva sulla main finale `7707e7b6d2` è **eseguita** e conferma gli stessi
conteggi. Ref completi e SHA-256 delle tre snapshot sono nell'evidenza collegata.

[Ledger aggiornato](upstream-import-2026-12-12-night19-ledger.json),
[snapshot e audit](upstream-import-2026-12-12-night19-evidence.json).
Il ledger eredita 355 identità dalla notte 18 con ref/digest immutabili, categorie
storiche 186/149/5 e 15 esclusioni. Aggiorna gli stati operativi; non è una nuova
certificazione di equivalenza di tutte le identità.

#2001, #1756, #2047 sw1–sw5, #555 e #1680 Windows restano chiuse con i limiti già
registrati. #1827 e parti macOS di #1680/#1905/#2047 restano rinviate a host macOS;
#1691, testo, tasti, recorder, #1855 e #1867 restano rinviati. Esclusioni #475,
nove consumer persona spenti e broker non costruito invariati. Nessuna modifica
a project-path-rules o preferiti cloud della #437; catalogo, schema, grammatica,
prefisso e default di produzione rimangono quelli di main.
