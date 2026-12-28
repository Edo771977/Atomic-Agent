# Notte 75 · Stima cloud e concorrenza Windows

Status: current
Owner: docs/reviews/

Rilievi del 27 e 28 dicembre 2026 su Windows, ora italiana. Il nome del rapporto prosegue la numerazione convenzionale. **Eseguita** la verifica dopo fetch di origin/main, base 873702dc29 con #711, #709, #710 e #712. Nessun candidato avviato. La sezione A include la seconda taratura della #714 del 28 dicembre.

## A. Inventario prima delle modifiche

**Eseguita** la ricerca delle chiamate a `estimateTokens` e `estimateTokensFromCounts`. Righe di main sotto `src/`, incluse le chiamate multiple sulla stessa riga. La classe riguarda il percorso della sessione.

| File e righe | Classe | Uso |
| --- | --- | --- |
| agent/cloud-document.ts 22,26,30 | cloud | Passo, corpo, quota in chiaro e JSON, anche sul collegamento di riserva |
| llm/provider/context-capacity.ts 7 | cloud | Verifica prima dell'invio |
| llm/provider/openai/openai-build-body.ts 466 | cloud | Spazio residuo per il ragionamento |
| llm/provider/openai/openai-native-messages.ts 125,144 | entrambi | Costo e coda del ragionamento |
| prompt/build-cloud-prompt.ts 46–48,55,57–59,64 | cloud | Registro, riassunto, parti fisse, coppie, sezioni e totale |
| prompt/build-prompt.ts 304,309,360,377,391,404,417,431–432,444,446,464,499,516,737,740 | locale | Dopo il ritorno cloud |
| prompt/build-prompt-world-conversation.ts 49–50,53 | locale | Taglio del mondo |
| prompt/clip-profile-section.ts 75,97,135 | locale | Profilo |
| prompt/fit-pinned-conversation.ts 66 | locale | Conversazione obbligatoria |
| prompt/render-loaded-tools.ts 45 | locale | Strumenti caricati |
| prompt/plan-compaction.ts 168 / 179–180 / 194,201–202 | entrambi / cloud / locale | Riassunto esistente, coda e vincoli da conservare |
| prompt/prompt-part-shares.ts 73,94 | entrambi | Ripartizione numerica nel pannello |
| prompt/tool-schema-parts.ts 57 | entrambi | Schema degli strumenti, inclusa anteprima |
| prompt/token-budget.ts 37,39,47 / 533–537 / 560,567 | entrambi / non pertinente / locale | Definizioni e formula da conteggi, verifica generica, troncamento |
| runtime/compaction-background.ts 119 | entrambi | Minimo di testo in background |
| runtime/compaction-extractive.ts 31,179,181 | entrambi | Righe e limite estrattivo |
| runtime/compaction-memory-flush.ts 304,316 | entrambi | Spazio per le osservazioni e singoli record |
| runtime/compaction-rolling.ts 30,37,75,112,119 | entrambi | Copertura, taglio, gruppi, riassunto e coda |
| runtime/context-compaction-chunks.ts 39,53 | entrambi | Identità dei record e blocchi |
| runtime/context-compaction-model.ts 126,128,130,135,141,206 | entrambi | Istruzioni, blocchi, avanzamento, verifica input e risposta |
| runtime/context-compaction-runner.ts 129 | entrambi | Scelta del metodo |
| session/conversation-turn.ts 1264,1306 | locale | Impacchettamento locale |
| import/handoff/fit-context.ts 80,82,84,86,132 | non pertinente | Preparazione dell'importazione fuori sessione |
| tools/os/code-map/code-map-render.ts 23,31 | non pertinente | Limite interno della mappa da conteggi |

Non pertinenti anche le asserzioni e fixture, i commenti, le riesportazioni e l'omonimo indipendente in `scripts/smoke-anthropic.ts` (120). Il contatore in byte resta una stima separata. Il pianificatore esclude già il registro cloud dal percorso di conteggio esatto.

<details>
<summary>Chiamate di test, tutte non pertinenti al percorso di produzione</summary>

| File sotto src | Righe su main |
| --- | --- |
| agent/step/step-repair-context-capacity.test.ts | 48 |
| agent/step/step-repair-template-split.test.ts | 81 |
| llm/provider/openai/openai-build-body.test.ts | 863, 867, 868, 882, 883 |
| llm/provider/openai/openai-native-messages.test.ts | 229, 235, 248, 255, 271, 322, 381 |
| prompt/answer-style.test.ts | 157, 158 |
| prompt/build-prompt.test.ts | 1685, 2023, 2024 |
| prompt/clip-profile-section.test.ts | 77, 111, 168, 206, 207, 208, 224, 259 |
| prompt/compact-prompt.test.ts | 57, 58 |
| prompt/fit-pinned-conversation.test.ts | 43 |
| prompt/plan-compaction.test.ts | 41, 69 |
| prompt/project-instruction-counts.test.ts | 44, 56, 67 |
| prompt/prompt-breakdown.test.ts | 57, 76, 84, 101 |
| prompt/stable-prefix.test.ts | 72, 73, 74 |
| prompt/token-budget.test.ts | 406 |
| prompt/tool-schema-parts.test.ts | 30 |
| prompt/tool-schema-privacy.test.ts | 24 |
| runtime/compaction-extractive.test.ts | 32, 36, 55, 74, 84 |
| runtime/compaction-rolling.test.ts | 42, 62, 69, 77, 101 |
| runtime/context-compaction-extractive.test.ts | 72 |
| runtime/context-compaction-rolling.test.ts | 185 |
| runtime/context-compaction.test.ts | 485, 493, 536, 592 |
| session/conversation-pack-bound.test.ts | 25 |
| session/conversation-pack-fork.test.ts | 98, 112 |
| session/conversation-pack-start.test.ts | 70 |
| session/conversation-turn.test.ts | 888, 922 |
| session/session-project.test.ts | 888 |

</details>

### Calibrazione su testo naturale

La prima taratura per ciascuna lingua usava una sola frase ripetuta. Le 260 letture senza rifiuti riguardavano esclusivamente quel campione di 13 scenari per 20 giri. La revisione Linux ha trovato rifiuti già sulla prima parte con messaggi naturali cinesi e giapponesi. I pesi di 0,66 e 0,55 erano stati scelti anche per rientrare nelle cinque parti delle vecchie fixture. Inoltre il taglio consentiva alla stima ponderata di usare il 97% del libero.

**Eseguita** la misura offline dei messaggi di TypeScript 5.9.3. Per ogni lingua si prendono i valori di `node_modules/typescript/lib/<lingua>/diagnosticMessages.generated.json` in ordine di file. «Prosa» conserva le righe con almeno il 70% di punti dello script pertinente, inclusi Han, hiragana e katakana per il giapponese. Si mescolano con `random.Random(75).shuffle` di Python 3.12, inizializzato separatamente per ogni serie. Un LF dopo ogni riga. La tabella misura un solo giro. Per l'arabo ho scritto 13 paragrafi diversi, riportati sotto, senza ripetizioni.

«Prima» indica la #714 a `3443df7b33`, «Ora» la stima cloud corretta. Ogni colonna di riferimento contiene il conteggio e l'errore percentuale calcolato come 100 × (stima nuova / conteggio − 1). T1 e T2 sono i due vocabolari locali originali, nello stesso ordine, senza token iniziale o riconoscimento di token speciali. Gli altri due sono vocabolari pubblici usati con `encode_ordinary` fuori dai checkout. Nessuna dipendenza aggiunta. La stima tiene il massimo tra costo ponderato, lunghezza UTF-16 divisa per 3,6 e parole per 1,4, con arrotondamento per eccesso.

| Testo | Caratteri | Prima | Ora | o200k_base | cl100k_base | T1 | T2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cinese semplificato | 62001 | 29666 | 38456 | 37891 (+1,49%) | 45713 (-15,88%) | 35388 (+8,67%) | 34638 (+11,02%) |
| Cinese semplificato, prosa | 13838 | 8209 | 11291 | 9703 (+16,37%) | 12418 (-9,08%) | 8660 (+30,38%) | 8168 (+38,23%) |
| Cinese tradizionale | 64730 | 30598 | 39511 | 45503 (-13,17%) | 60166 (-34,33%) | 39580 (-0,17%) | 38415 (+2,85%) |
| Cinese tradizionale, prosa | 12747 | 7597 | 10461 | 11644 (-10,16%) | 16331 (-35,94%) | 9631 (+8,62%) | 9004 (+16,18%) |
| Giapponese | 94862 | 44761 | 50514 | 55521 (-9,02%) | 74171 (-31,90%) | 43420 (+16,34%) | 44301 (+14,02%) |
| Giapponese, prosa | 34152 | 17945 | 20648 | 22232 (-7,12%) | 30570 (-32,46%) | 16379 (+26,06%) | 16807 (+22,85%) |
| Coreano | 92055 | 47166 | 47166 | 46630 (+1,15%) | 62931 (-25,05%) | 46303 (+1,86%) | 44064 (+7,04%) |
| Coreano, prosa | 15896 | 9540 | 9540 | 8864 (+7,63%) | 13075 (-27,04%) | 8866 (+7,60%) | 8321 (+14,65%) |
| Italiano | 181456 | 50405 | 50405 | 45383 (+11,07%) | 49426 (+1,98%) | 45431 (+10,95%) | 44373 (+13,59%) |
| Arabo | 1652 | 623 | 623 | 506 (+23,12%) | 1150 (-45,83%) | 562 (+10,85%) | 483 (+28,99%) |

<details>
<summary>Campione arabo, righe separate da LF senza LF finale</summary>

```text
في صباح يوم الخميس، وصلت إلى المحطة قبل موعد القطار بنصف ساعة. كان المطر قد توقف، لكن الأرصفة ظلت مبللة وكانت الريح تدفع الأوراق في اتجاه النهر.
سألت الموظفة عن الطريق إلى المتحف، فأشارت إلى جسر حجري خلف السوق وقالت إن الحافلة تمر كل عشرين دقيقة ما عدا أيام العطل.
عندما فتحنا الصندوق وجدنا صورا قديمة ودفتر حسابات صغيرا. على الصفحة الأولى رسم أحدهم خريطة للقرية ووضع علامة بجوار بئر لم تعد موجودة.
تحتاج الشتلات في أسابيعها الأولى إلى ضوء غير مباشر وتربة رطبة. تجنب الإفراط في الري لأن الماء الراكد يمنع وصول الهواء إلى الجذور.
هل يمكن تغيير عنوان التسليم بعد إتمام الطلب؟ اتصل بخدمة العملاء وأرسل رقم الفاتورة مع العنوان الجديد قبل خروج الشحنة من المستودع.
ارتفعت تكاليف النقل في الربع الأخير من السنة، بينما انخفض سعر القمح في الأسواق المحلية. ويناقش المجلس غدا خطة لدعم المزارعين الصغار.
لا يتطلب تثبيت التحديث إعادة تشغيل الجهاز. احفظ عملك، ثم افتح قائمة الإعدادات واختر اللغة التي تفضلها وانتظر حتى يكتمل التنزيل.
تختلف مدة النهار باختلاف خطوط العرض والفصول. وفي بعض المناطق القريبة من القطب لا تغيب الشمس طوال أسابيع متتالية.
قبل بدء المباراة بدقائق، امتلأت المدرجات بالعائلات ورفع الأطفال أعلام فرقهم. انتهى اللقاء بالتعادل بعدما سجل الضيوف هدفا في الوقت الإضافي.
أضيفي البصل المفروم إلى الزيت الساخن وقلبيه حتى يصبح لونه ذهبيا، ثم ضعي العدس والكمون واتركي الخليط على نار هادئة.
يضم المعرض أعمالا من الخزف والزجاج الملون، وتقام في القاعة المجاورة ورشة مجانية لتعليم مبادئ الخط العربي للمبتدئين.
قررت البلدية توسيع شبكة مسارات الدراجات لربط المدارس بالأحياء السكنية، وطلبت من السكان تقديم ملاحظاتهم قبل نهاية الشهر.
في المساء جلس جدي قرب النافذة يروي لنا كيف كان الصيادون يستدلون بالنجوم على طريق العودة إلى الميناء حين لم تكن لديهم أجهزة ملاحة.
```

</details>

### Scelta dei pesi e margine

**Simulata** la risposta del fornitore, con soglia di accettazione della prova fissata al 97% dell'intera finestra, riserva inclusa. Il prodotto usa **l'80% dello spazio libero** per dividere i documenti, con la stessa regola per ogni scrittura. Ricontrolla la proiezione con escape e indicazioni per proseguire. La ricerca incrementale di `prefixCap` conserva la stessa struttura e ora riceve solo testo e quota. La parte finale che entra intera può costare più di una parte tagliata. Per questo il picco non cala sempre al crescere del peso.

La ricerca a passi di 0,01 è partita dal prototipo della revisione per Han e dal primo incremento sul vecchio peso per i kana. La coppia minima trovata nei casi provati è **0,93 per gli ideogrammi ordinari e 0,59 per i kana**. Invariati hangul 0,72, arabo 0,40, ideogrammi supplementari 3,60 e pesi delle emoji.

- Con 0,90 la revisione Linux ha misurato 201.246 token per la prosa tradizionale a 200.000. Qui lo stesso prototipo su un diverso mescolamento ha raggiunto 185.943. A 0,89 ho misurato 216.406 sull'ultima richiesta e a 0,87 ancora 199.615, troppo vicino al limite.
- A 128.000 la prosa tradizionale raggiunge 128.569 con 0,91 su Windows. Con 0,92 scende a 116.832, ma con il profilo Linux simulato arriva a 131.293. Con 0,93 il profilo Linux simulato arriva a 116.151.
- Con Han 0,93, profilo Linux simulato e catalogo ridotto a 128.000, la prosa giapponese arriva a 131.595 con 0,56, 134.655 con 0,57 e 137.639 con 0,58. A 0,59 passa in cinque parti con un picco di 113.669. Anche il giapponese completo è incluso nella misura finale.
- **Non eseguita** una replica nativa su Linux in questa sessione. Il motore Docker locale non era attivo. Il profilo simulato cambia `capabilities.platform` in `linux` sullo stesso host Windows. I picchi dipendono anche dal percorso temporaneo, dalla distribuzione delle righe, dal catalogo e dall'ultima parte. Il minimo è empirico.

### Invio e letture

**Eseguita** su Windows la lettura di file reali con il ciclo di `cloud-document-loop.test.ts`, strumenti nativi, sessione in memoria, giornale e compattazione. Per riempire il documento si rimescola ogni volta la lista corrente con lo stesso generatore, poi si taglia a 600.000 caratteri a 128.000 o 1.000.000 a 200.000. **Simulata** la risposta del fornitore. A ogni passo si conta `JSON.stringify(body)` con `o200k_base`, si sommano 16.384 token e si rifiuta oltre la finestra. Il picco è il massimo di tutta la lettura, inclusa la riserva.

Su `3443df7b33` si fermano 12 delle 18 letture singole con il catalogo completo. **Non eseguita** la misura precedente per il lotto triplo naturale (—). Dopo la modifica tutte e 40 le letture, 20 per catalogo, arrivano alla risposta senza avvisi e ricostruiscono esattamente ogni sorgente. Le colonne centrali usano tutti gli strumenti. L'ultima riporta parti, rifiuti e picco con i soli strumenti di lettura e risposta. Per tre file distinti con lo stesso testo nello stesso turno le parti sono sommate sui tre file. Per esempio, 66 significa 22 parti per file.

| Testo | Finestra | Rifiuti prima | Parti | Rifiuti | Picco | Margine | Ridotto P/R/picco |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cinese semplificato | 128000 | 1 | 7 | 0 | 117102 | 8,51% | 5/0/106573 |
| Cinese semplificato | 200000 | 1 | 6 | 0 | 167966 | 16,02% | 5/0/165155 |
| Cinese semplificato, prosa | 128000 | 1 | 10 | 0 | 102855 | 19,64% | 6/0/96153 |
| Cinese semplificato, prosa | 200000 | 1 | 8 | 0 | 154374 | 22,81% | 6/0/147670 |
| Cinese tradizionale | 128000 | 1 | 7 | 0 | 118282 | 7,59% | 5/0/120730 |
| Cinese tradizionale | 200000 | 1 | 6 | 0 | 186319 | 6,84% | 5/0/188783 |
| Cinese tradizionale, prosa | 128000 | 1 | 10 | 0 | 116160 | 9,25% | 6/0/117393 |
| Cinese tradizionale, prosa | 200000 | 1 | 8 | 0 | 182009 | 9,00% | 6/0/183247 |
| Giapponese | 128000 | 1 | 6 | 0 | 117093 | 8,52% | 4/0/115579 |
| Giapponese | 200000 | 1 | 5 | 0 | 179635 | 10,18% | 4/0/180151 |
| Giapponese, prosa | 128000 | 1 | 7 | 0 | 113824 | 11,08% | 5/0/113705 |
| Giapponese, prosa | 200000 | 1 | 6 | 0 | 177180 | 11,41% | 5/0/177017 |
| Coreano | 128000 | 0 | 6 | 0 | 109468 | 14,48% | 4/0/106563 |
| Coreano | 200000 | 0 | 5 | 0 | 167985 | 16,01% | 4/0/165071 |
| Coreano, prosa | 128000 | 0 | 7 | 0 | 106363 | 16,90% | 5/0/101767 |
| Coreano, prosa | 200000 | 0 | 6 | 0 | 161643 | 19,18% | 5/0/157039 |
| Italiano | 128000 | 0 | 3 | 0 | 112103 | 12,42% | 2/0/99465 |
| Italiano | 200000 | 0 | 3 | 0 | 158649 | 20,68% | 2/0/153228 |
| Cinese semplificato × 3 | 128000 | — | 66 | 0 | 109762 | 14,25% | 42/0/106722 |
| Cinese semplificato × 3 | 200000 | — | 54 | 0 | 168377 | 15,81% | 42/0/165374 |

**Simulata** anche la matrice del profilo Linux a catalogo completo su tradizionale e giapponese, completi e in prosa. Otto ricostruzioni identiche, zero rifiuti. Picchi massimi di 118.239 a 128.000 e 186.338 a 200.000.

### Regressioni e compattazione

- **Simulata** la lettura nella suite predefinita con i dati installati di TypeScript in ordine di file, prosa tradizionale a 0,914 token per carattere e giapponese completo a 0,585. Il fornitore di test aggiunge 38.400 token per catalogo e messaggi iniziali e 16.384 di riserva. Tutti e quattro i casi erano rossi a `3443df7b33`. Ora controllano risposta finale, assenza di rifiuti, margine del 3%, offset e uguaglianza con il file. Nelle sole fixture numerate `chinese` e `japanese` il massimo passa da cinque alle parti necessarie, rispettivamente 8 e 7 a 128.000 e 7 e 6 a 200.000. Restano le prove di rifiuto esplicito a un token per carattere.
- **Simulata** la conversazione a 128.000 con 200 righe cinesi per passo, risposta breve e riassunto cinese di 500 caratteri. **Eseguita** la tokenizzazione T1 dei corpi con riserva di 16.384. Completati 80 passi senza rifiuti, picco 90.461. Undici compattazioni ai passi 19, 25, 31, 37, 43, 49, 55, 61, 67, 73 e 79, contro sette della prima taratura. La maggiore prudenza può aumentare le chiamate di compattazione.
- **Simulata** la verifica dei riassunti. Usare i nuovi pesi anche per respingere un riassunto già scritto causava quattro sostituzioni con estratti in quattro compattazioni automatiche. In modalità con riassunto generato obbligatorio falliva il primo tentativo e i successivi automatici erano sospesi per il turno. Due regressioni rosse lo hanno confermato con i nuovi pesi. Il limite di 2.048 token conserva il criterio di ammissione precedente per l'output già generato. Ogni ingresso successivo e la verifica della riduzione del contesto applicano i pesi nuovi. Un riassunto eccessivo secondo il criterio originale viene ancora scartato.
- **Simulata** la ripetizione su 40 passi per caso. Prosa semplificata e tradizionale a 500, 2.000 e 3.000 caratteri e giapponese a 500, 2.000 e 3.800, in entrambe le modalità. I tre riassunti lunghi passano da 1.794, 1.799 e 2.013 token per l'ammissione a 2.472, 2.481 e 2.318 per il contesto. Conservati tutti e 72 i riassunti generati in 18 sequenze. **Non eseguita** una valutazione semantica.
- **Simulato** il collegamento di riserva da 200.000 a 128.000 e ritorno. La coppia documento e chiamata può sparire dalla singola richiesta con un avviso. Il giornale conserva il testo per il ritorno. **Eseguita** la prova sulle 5.800, 5.900, 6.100, 6.150 e 6.190 righe cinesi a 128.000. T2 misura con riserva 120.809, 122.609, 126.209, 127.109 e 127.829 token. Il controllo del passo e del corpo li accetta tutti anche se la stima ponderata è superiore. Nessun nuovo veto della sola stima in `assertContextCapacity`. Rimane il rifiuto dell'input ordinario fuori misura.
- **Eseguita** la verifica contro la base main `873702dc29` su 40 documenti latini cloud in otto famiglie e cinque dimensioni, oltre a una sessione cinese locale. Identici byte del prefisso, testo piatto, messaggi, corpo e conteggi. La #713 successiva riguarda il blocco del progetto su Windows.

**Eseguita** la misura del taglio su 600.000 caratteri sintetici, quota 80.000 per il solo `prefixCap`. Mediane in ms di 21 coppie a ordine alternato dopo tre riscaldamenti. I due confronti sono esecuzioni separate e i tempi assoluti risentono del carico della macchina. Il costo del taglio cinese cresce rispetto alla base main e resta vicino alla precedente #714.

| Misura | Base main | Correzione nello stesso giro | Prima #714 | Correzione nello stesso giro |
| --- | ---: | ---: | ---: | ---: |
| Taglio italiano | 132,67 | 119,14 | 73,10 | 74,06 |
| Solo prefisso italiano | 66,47 | 8,93 | 4,80 | 4,79 |
| Taglio cinese | 63,15 | 93,43 | 63,59 | 60,03 |
| Solo prefisso cinese | 38,50 | 7,42 | 5,42 | 4,96 |

### Vocabolari più costosi e recupero proposto

**Simulata** la stessa prosa tradizionale con `cl100k_base` e il catalogo completo. Sul campione il costo è 1,281 token per carattere. La prima richiesta con il documento viene rifiutata a 139.170 e 230.307 token, riserva inclusa. Oggi il ciclo prova a liberare spazio compattando la cronologia. Se non ci riesce, il turno termina con `loop_failed` e la persona legge che la conversazione supera la finestra e che occorre una nuova sessione o una finestra maggiore. In questi due casi non riceve la lettura.

**Non eseguita** la modifica seguente, proposta per un intervento separato.

1. In `agent-loop.ts` e `turn/overflow-compaction.ts` riconoscere solo un rifiuto di dimensione confermato prima di emettere contenuto. Condividere il limite esistente di un solo nuovo tentativo nel turno con la compattazione. Escludere annullamenti, errori generici e richieste senza un documento appena letto.
2. In `step/step-commit.ts` conservare per il solo tentativo i dati necessari a riproiettare il lotto. In `cloud-document.ts` ridurre la quota in base ai conteggi restituiti o dimezzarla in loro assenza. Usare `documentPart` per ricostruire offset, pagina, avviso e continuazione. Ricalcolare il corpo serializzato senza rieseguire strumenti.
3. Allineare la porzione mostrata, le prove di lettura e l'offset per il passo seguente senza riscrivere il giornale persistente. Verificare coppie e identificativi nei lotti, limiti del collegamento di riserva, percorsi privati e file cambiati. Evitare salti o duplicati, perdita di risultati paralleli, doppie spese e duplicazione dello streaming. Al secondo rifiuto mantenere l'errore esplicito.

## B. Blocco del progetto

**Eseguita** su Windows la riproduzione controllata in una cartella temporanea con spazi. Si mantiene aperto un handle che ammette l'eliminazione, si imposta FileDispositionInfo con SetFileInformationByHandle e si tenta l'apertura esclusiva da un altro processo. Mentre il riferimento è aperto, sia l'apertura diretta sia main danno EPERM. Rilascio dopo 150 ms, acquisizione corretta a 164 ms, 20/20 giri riusciti con la correzione. Dimostrata una finestra di eliminazione pendente. **Non dimostrato** che fosse questa la causa del singolo episodio della notte 74. Nessuna riproduzione spontanea nei 30 giri iniziali.

**Eseguite** 55 ripetizioni verdi consecutive di tre file, incluse due scritture concorrenti da 150 tentativi ciascuna per giro. Ogni figlio deve uscire con zero e stampare un intero. Si attendono entrambi anche in caso di errore. Rimane l'uguaglianza fra somma delle conferme e sequenza finale. I 55 giri precedono l’ultima asserzione simulata sulla sostituzione del file. La selezione finale di cinque file passa 62/62. Aggiunti alla CI Windows i test delle decisioni e quelli simulati dei tentativi, senza modificare il limite del job.

**Simulati** EPERM, EACCES, EBUSY, indisponibilità della directory, errore permanente e scrittura parziale. Cinque fallimenti su main, tutti verdi dopo. L'attesa riguarda solo l'apertura esclusiva Windows, entro waitMs. Si mantiene l'errore iniziale, con uscita immediata quando la directory risulta sicuramente non scrivibile. Il controllo di accesso non dimostra tutte le ACL. Chiusura in finally, rimozione del file parziale solo a identità verificata, nessuna ripetizione del lavoro o cancellazione del sostituto. Se anche il filesystem impedisce la verifica dell'identità o la rimozione, il recupero del lock obsoleto rimane necessario. **Non eseguita** la modifica delle ACL dell'host.


**Eseguiti** 20 giri di acquisizione, scrittura e rilascio in un sottoprogetto con spazi, anche tramite junction, alias corto Windows 8.3 e unità diversa da C: mappata con subst. **Non eseguita** la prova end-to-end con symlink nativo, creazione negata con EPERM. La junction è stata verificata separatamente. Il [job Windows della #713](https://github.com/Edo771977/Atomic-Agent/actions/runs/52182727414/job/161363765911) è verde in 24 min 40 s su 45 disponibili.

## C. Resto di src su Windows

**Eseguita** la misura su main, fuori dalla sandbox, con Node 26.13.1 e installazione pulita da lockfile (`npm ci --no-audit --no-fund`). Sei esecuzioni in serie di `node node_modules/vitest/vitest.mjs run --maxWorkers=1` con i percorsi indicati. Per riprodurre un rosso usare come filtro il file indicato, con suffisso `.test.ts` sotto `src/`. Nel caso di `serve-command` mantenere l'ordine del file. I conteggi sono del primo giro, inclusi i fallimenti risolti nelle prove di controllo. H = host, T = test non portabile, P = prodotto, I = intermittente. La classificazione riguarda singole asserzioni di test fallite. I condizionali sono quelli già previsti dalla suite.

| Blocco | File | Verdi | Rossi | Condizionali | H | T | P | I |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tools, skills, llm residui | 504 | 7156 | 26 | 538 | 11 | 11 | 1 | 3 |
| runtime, memory, config | 329 | 4801 | 4 | 807 | 3 | 1 | 0 | 0 |
| http, sidecar, sandbox | 221 | 1738 | 17 | 55 | 8 | 9 | 0 | 0 |
| local-llm, channels, cli | 406 | 4936 | 12 | 56 | 7 | 5 | 0 | 0 |
| tui | 528 | 5836 | 0 | 13 | 0 | 0 | 0 | 0 |
| Altre cartelle | 404 | 8141 | 1 | 13 | 1 | 0 | 0 | 0 |
| **Totale** | **2392** | **32608** | **60** | **1482** | **30** | **26** | **1** | **3** |

Ultimo blocco con analytics, approval, atomic-mail, bundling, composio, error-reporting, fit-test, github, hooks, i18n, import, integrations, logbook, mcp, mentions, native, notifications, plugins, policy, privacy, recipes, replay, scheduler, setup-share, tasks, tracing, types, uninstall e update. Nessun file di test in types.

**Eseguito** il confronto delle identità dei file con i sei resoconti JSON. Presenti tutti i 2.392 file residui una volta ciascuno, 2.372 con almeno un test attivo. **Non rieseguiti integralmente** i gruppi già coperti la notte 74, ossia agent, agent-profiles, compressor, prompt, session, tools/os, tools/verify, llm/provider e skills/learning. Su alcuni di questi sono state fatte le prove mirate di A e B. **Non eseguiti** i casi condizionati da piattaforma, dipendenze o adesione esplicita, senza modificare alcuna condizione. In particolare `tui/pty` è l'unica cartella del residuo con file di test ma senza casi attivi.

<details>
<summary>Venti file interamente condizionali</summary>

- `hooks/hook-runner.test.ts`
- `native/windows-process-host.test.ts`
- `runtime/scenario-consumer-e2e.test.ts`
- `runtime/scenario-consumer-files.test.ts`
- `runtime/scenario-replacement.test.ts`
- `sandbox/command-job.test.ts`
- `sandbox/os-sandbox-runtime.test.ts`
- `sandbox/os-sandbox-sockets.test.ts`
- `tools/browser/browser-network-causality.test.ts`
- `tools/browser/browser-network-observation.test.ts`
- `tools/browser/final-launch-windows.test.ts`
- `tools/browser/macos-chrome-session.test.ts`
- `tools/browser/scenario-browser-link.test.ts`
- `tools/local-read-preview-host.test.ts`
- `tools/read-scope/read-scope-roots.test.ts`
- `tools/read-scope/read-scope-shell.test.ts`
- `tools/read-scope/skill-write-targets.test.ts`
- `tui/debug-bundle/write-private-file.test.ts`
- `tui/pty/tui-real-terminal.test.ts`
- `uninstall/resolve-uninstall-plan.test.ts`

</details>

### Cause e controlli

- **Eseguita, H**. EPERM alla creazione di symlink in `skills/workspace-skills` (5), `skills/skill-loader`, `skills/install-local-skill`, `skills/hub/skill-lock`, `skills/hub/scan-skill-dir` (2), `runtime/project-instructions` (2), `runtime/project-trust` e `local-llm/core/core-contract`. In `local-llm/backend/backend-installer-stable-repo` il file della libreria Linux estratto dal campione non risulta un collegamento. Attribuzione al vincolo dell'host per inferenza. In `skills/skill-script-runner` Bash di sistema esce con 1 sullo script shell.
- **Eseguita, H**. Con il percorso moduli ereditato da PowerShell moderno, Windows PowerShell non carica il modulo Security per `Get-Acl`. Il registro dei token rifiuta l'aggiornamento. Falliscono `http/http-token-store` (7), `http/scoped-auth`, `cli/http-command` (4) e la prova ACL di `cli/memory-backup`. Su file temporanei nuovi, protezione applicata ma verifica negativa 20/20. Con `PSModulePath` impostato per il solo processo di prova su `%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules`, verifica positiva 20/20, HTTP 45 verdi e un condizionale, CLI HTTP 17/17 e prova ACL del backup verde. Proposta per il figlio di verifica, usare il percorso dei moduli di sistema come nel controllo d'identità del blocco dell'applicazione. Mantenere il rifiuto se la protezione è incerta.
- **Simulate, T**, con percorsi e piattaforme di fixture. `tools/coerce-tool-args` (2) usa percorsi assoluti Unix ambigui. `tools/read-scope/state-secrets` (9) presuppone procfs in sette casi e la grafia Unix di due percorsi correttamente individuati in forma Windows. `runtime/composition/runtime-egress-guard` usa una radice Unix. **Eseguiti** 20 giri con sottocartelle Windows e politica simulata, rispettati sia i divieti sia gli usi ammessi. `sandbox/os-sandbox` simula Linux e macOS con percorsi Windows, sette differenze sui percorsi e due sovrapposizioni con lo stato protetto. Differenze sui separatori anche in `channels/build-extra-channels`, `cli/memory-backup` e `cli/skill-history-command`.
- **Eseguita con runtime simulato, T**. In `cli/serve-command` il test del tunnel azzera sia PATH sia Path. Su Windows sono la stessa variabile. Viene meno anche `icacls` e dopo il ripristino del mock il percorso resta vuoto. Il primo caso si ferma prima del messaggio sul tunnel, il secondo interroga la lista di mascheramento di un avvio precedente. In isolamento i due casi di mascheramento passano. In 20 sequenze controllate il servizio si è sempre fermato prima dell'avvio a percorso vuoto. Ripristinando il percorso, la chiave temporanea è stata sempre mascherata. Proposta per il test, isolare la ricerca dell'eseguibile del tunnel e azzerare lo stato della spia a ogni caso.
- **Eseguita, I**. Chromium reale supera il tempo utile durante le prove che escludono l'attesa umana, una in `tools/browser/scenario-replay`, due in `tools/browser/scenario-replay-approval`. Instabilità già segnalata nella consegna per scenario-replay. Localmente i tre casi sono rimasti rossi in tutti e tre i giri isolati con il filtro `-t "excludes human"`. L'attribuzione dei due casi di approvazione alla stessa sensibilità temporale è un'ipotesi. Non ho osservato alternanza sul PC in questa misura. Nessuna modifica delle soglie.

- **Eseguita, H**. In `plugins/plugin-install` fallisce la creazione del symlink con EPERM, unico rosso dell'ultimo blocco.

### Prodotto

**Eseguita, P**. Su Windows `skills/eval/checks.test.ts` fallisce nella pulizia con EPERM dopo la scadenza del comando. In `skills/eval/checks.ts` il timer termina la shell e restituisce subito l'esito. Riproduzione indipendente con `runCheck`, tipo command, scadenza 500 ms e comando `node probe.cjs` in una cartella temporanea. Lo script scrive un indicatore subito e un secondo dopo 1.300 ms. In 20/20 giri il secondo file mancava al ritorno per timeout ed era presente due secondi dopo. La verifica può modificare i file dopo l'esito, interferire con quella successiva e bloccare la pulizia. I comandi di valutazione sono autorizzati come codice fidato. Non è stato dimostrato un superamento dei permessi. Proposta, gestire l'albero dei processi con un Job Object Windows e attenderne la chiusura con limite esplicito, segnalando quando non è confermata.

### Se tasklist impiega 30 secondi

**Eseguita** sul PC una prova con il processo di misura come bersaglio dell'anteprima e approvazione negata da un mock. Primo campione, 514 righe in 812 ms per la lista, PID risolto in 322 ms. Altri 20 giri, liste fra 716 e 877 ms, anteprime fra 263 e 366 ms. **Non eseguita** alcuna terminazione di processi. La lentezza di 30 secondi non è stata osservata durante questa prova.

**Simulata** la scadenza restituendo `timedOut: true` dal comando. La chiusura del processo può prolungare l'attesa oltre il timer. Entrambi gli strumenti ignorano il flag.

| Strumento | Timer | Cosa vede la persona |
| --- | ---: | --- |
| `os.proc.list` | 15 s | Con codice nullo o 1, messaggio di uscita di tasklist privo di spiegazione del timeout. Con codice 0, lista vuota accettata. Con dati parziali e codice 0, per lettura del codice, lista potenzialmente incompleta. |
| `os.proc.kill` | 5 s | Nell'anteprima, se manca una riga, PID dichiarato inesistente senza averlo accertato. Con output parziale può essere usata la prima riga. La richiesta di approvazione rimane. |

Proposta per entrambi, trattare la scadenza prima di leggere codice e output, scartare i dati parziali, mostrare il tempo scaduto e offrire un nuovo tentativo. Per la terminazione distinguere identità non verificata da processo assente, permettere la verifica umana e riconfermare l'identità prima del segnale. **Non realizzata** alcuna modifica di C.

## D. Upstream

**Eseguiti** fetch reale di upstream/main e `npm run upstream:status`. Nessun nuovo commit rispetto alla notte 74. Nessun import.

## E. Verifiche e stato delle PR

**Eseguita** la verifica locale con `NODE_OPTIONS` rimosso prima dei test. Su #714 superati `lint`, `imports:check`, `typecheck:tests` (659 diagnostici già registrati, nessuno nuovo) e `docs:check`. Con il worker web abilitato e la raccolta esplicita della memoria, la selezione comprende `src/prompt/`, `src/agent/cloud*`, `src/agent/step*`, `src/llm/provider/openai/`, compattazione, contesto documenti e capacità. Passati 180 file e 2.982 test. Ripetuti i tre file mirati dopo aver fissato le soglie per finestra, 52/52. Nessuna nuova esclusione o quarantena.

**Non eseguita** localmente la misura W10.2 nei processi separati. Vitest marca come saltati i 64 casi condizionati di `step-main-parity.test.ts` nel lancio ordinario. La CI li attiva con `ATOMIC_AGENT_W102_COST_GATE=1` nei job per i tre trasporti. Non sono inclusi nei 2.982 né dichiarati verdi prima del risultato. **Non eseguita** inferenza su un servizio remoto. Nessun nuovo pacchetto nel repository.

**Eseguita** la lettura di GitHub alle 21:17 CET del 28 dicembre 2026. La #713 è stata unita alle 07:59 CET. Le altre due PR restano aperte sui rami originali. La #714 contiene la correzione, la #715 registra i dati. Nessuna unione eseguita durante la correzione.

| PR | Stato | Testa osservata | Verdi | In corso | Saltati da GitHub | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| [#713](https://github.com/Edo771977/Atomic-Agent/pull/713) | Unita | `513facf40e` | 22 | 0 | 0 | 0 |
| [#714](https://github.com/Edo771977/Atomic-Agent/pull/714/checks) | Aperta | `105607a326` | 4 | 15 | 1 | 0 |
| [#715](https://github.com/Edo771977/Atomic-Agent/pull/715/checks) | Aperta | `c1db42107a` | 21 | 0 | 1 | 0 |

Il job condizionale è [promptfoo sulla #714](https://github.com/Edo771977/Atomic-Agent/actions/runs/52377003258/job/162007485360) e [sulla #715](https://github.com/Edo771977/Atomic-Agent/actions/runs/52188757095/job/161383288478). La riga della #715 fotografa la testa precedente al commit che registra questa tabella. Il push del rapporto avvia un nuovo ciclo.
