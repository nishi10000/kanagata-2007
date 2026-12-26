// All dialogue, schedules and jobs are fiction.
const skills=[
'図面読解|Drawings','工程設計|Process','材料成形|Forming','機械加工|Machining','型仕上げ|Fitting','刃先観察|Cut edges','測定検具|Gauging','原因分析|Diagnosis','工程負荷|Scheduling','搬送検討|Transfer','原価計算|Costing','顧客折衝|Negotiation','外注管理|Suppliers','指導記録|Mentoring']
const work=[
'新旧図を重ねる|Overlay revisions','中間品を並べる|Sort stage samples','曲げ戻りを比べる|Compare springback','加工順を組む|Plan machining','当たりを見る|Read contact marks','切り口を調べる|Check cut edges','基準面を合わせる|Align datums','不具合を追う|Trace defects','空き枠を探す|Find a slot','搬送軌跡を追う|Trace the feed','実工数を集計|Count real hours','客先と打合せ|Meet the client','発注票を確認|Check orders','引継ぎを書く|Write a handoff']
const weeks=[
['図面の夏|Summer on paper',0,1,8,'プログレの工程を読む。帯のまま、何がどこまで変わる？|Read the progressive die layout. Follow the strip through each station.'],
['つながった部品|Holding by a thread',1,5,2,'材料を節約しながら、帯材を安定して送れるか。|Save stock while keeping the strip stable.'],
['町の加工屋|The small shop',12,3,10,'パンチを発注する。見積もりの小さな字まで読もう。|Order a punch. Read the fine print on the quote.'],
['ぶとくひん|Prototype parts',6,7,13,'作業者を手伝い、試作用の部品をそろえる。|Help the crew collect parts for a prototype.'],
['海の向こう|Across the sea',12,11,0,'インナー部品の型を海外へ外注。設変が一件。|An overseas shop is building the inner panel die. A revision arrives.'],
['木箱の中身|Inside the crate',8,10,3,'部品が港に着く。組付けまでの時間を確保しよう。|Parts reach port. Leave time to get them to assembly.'],
['赤ペンの跡|Red on steel',4,6,2,'型合わせ。平井さんが見ているのは、どっちの面だ？|Die fitting. Which face is Hirai looking at?'],
['移管の夜|Moving night',8,12,11,'別工程の型が遅れている。誰に続きを託す？|Another die is behind. Who finishes it?'],
['試し打ち|First hits',2,7,4,'打ったインナーにしわ。前回の条件を確かめる。|Wrinkles in the inner panel. Check the last trial conditions.'],
['ラインを流せ|Line trial',9,1,7,'トランスファーの工程間で何が起きるか追う。|Track what happens between transfer stations.'],
['納品のあと|After delivery',11,9,6,'型を届けたあと、現地で必要な仕事を確かめる。|Find out what the receiving crew still needs.'],
['次の見積もり|Next estimate',13,10,0,'三か月の記録を次の新人と係長に渡そう。|Get your records to the next rookie and the chief.']]
const friends=['平井さん|Hirai','係長|Chief','同期の森|Mori','検査の吉野|Yoshino']
const visits=[
['「手帳か？　俺の記憶は土日で消える」|“The notebook? Weekends wipe my memory.”','「書くのは時間だけじゃない。誰を待たせたかだ」|“Write down who had to wait for you, too.”','「昔、二時間残ったら次の見積もりから二時間消えた」|“I stayed two hours late once. They cut two hours from the next estimate.”','「このページ、今度はお前が書け」古い手帳に初めて俺の字が載った。|“Your turn.” My writing joins his in the battered book.'],
['「電話の前に水を飲む。向こうが怒ってると長いから」|“Drink first. An angry customer can go on for hours.”','「俺だって金曜は帰りたい。野球の中継がある」|“I like Fridays off too. Baseball’s on.”','受話器を置く。「納期は動く。動かす理由が要る」|He hangs up. “Dates can move. Give me a reason.”','「次は俺が隣でメモ取るから、お前が話せ」|“Next call is yours. I’ll take notes.”'],
['バス停で森と半分ずつアイスを食べた。棒は二本ともハズレ。|Mori and I split an ice pop at the bus stop. Neither stick won.','「夏祭り、会社の窓から見るのだけは嫌だな」|“Can we please see the festival from somewhere besides work?”','「俺、面接受けてるんだ」バスが来ても森は乗らなかった。|“I’m interviewing.” The bus came. Mori stayed.','「辞めても遊ぼうな」初めて会社の外で会う約束をした。|“Let’s hang out after I quit.” Our first plan outside work.'],
['「合格印、押してみる？」練習用の紙がもう真っ赤だ。|“Try the stamp?” The practice sheet is solid red.','「測った人も書いてね。未来の私が助かる」|“Write the inspector’s name. Future me will thank you.”','「品物を捨てても、測った姿勢は写真に残せるよ」|“Even if the part goes, a photo keeps the setup.”','「いつもの控え、取ってあるよ」言う前に机から出てきた。|“Here’s your copy.” She had it out before I asked.']]
const episodes=[]
function event(title,who,body,...options){episodes.push({title,who,body,options})}
// effect codes are resolved in summer-engine.js
event('二枚の最新版|Two latest versions',1,'俺「新しい方を配りました」平井「紙と図面、どっちが新しい？」|“I gave them the new one.” Hirai looks up. “New paper or new drawing?”',
['改訂欄を照合|Compare revisions','q','紙は今朝。図面は先月。危なかった。|Today’s paper, last month’s drawing. Close.','rev'],
['設計に走る|Run to design','rush','階段で設計の人とすれ違った。もう一往復。|Passed the designer on the stairs. Another lap.'],
['配布先を記録|Log recipients','note','一枚足りない。俺の尻の下だ。|One missing. I’m sitting on it.'])
event('工程板の磁石|Magnetic deadline',2,'係長「磁石を左にずらせば一日早まる」俺「機械も磁石で動きます？」|“Slide the magnet left. A day saved!” “Do the machines run on magnets too?”',
['先行できる加工を聞く|Ask what can start','time','先に空いたのは加工機。次は人を探す。|A machine is free. Now we need a person.'],
['応援枠を予約|Book backup','buy','予定表に初めて人の名前が入った。|A human name finally appears on the chart.'],
['先輩と帰る|Walk home with Hirai','rest','「夕飯の予約も守れよ」|“Keep your dinner appointment too.”'])
event('一ミリの節約|Saving a millimeter',1,'帯材のつなぎを細くすれば安い。平井「で、次の工程まで何がこいつを連れてく？」|A narrower carrier saves stock. “What gets this piece to the next station?”',
['途中の帯を残す|Keep a strip sample','q','切り離すと消える証拠が、ここにはある。|Once cut loose, this evidence is gone.','strip'],
['歩留まりを試算|Estimate yield','cash','一個じゃ一円未満。年で見ると俺の顔が変わる。|A fraction of a yen each. The annual total turns my head.'],
['送り確認を追加|Book a feed check','buy','材料費の会議に、初めて送りの担当が来た。|The feed specialist joins the cost meeting.'])
event('消えた丸いカス|The missing slug',1,'途中から小さな丸い打痕。俺「誰か判子押しました？」|Tiny round dents appear halfway through. “Did someone stamp these?”',
['発生順に並べる|Sort by hit order','q','最初の一枚にはない。境目を検査に伝えた。|The first is clean. Inspection gets the cutoff.'],
['保全に相談|Ask maintenance','ally','「判子なら毎回同じ場所に押すよ」|“A stamp would be in the same spot.”'],
['選別応援を呼ぶ|Hire sorting help','buy','一個の丸を十人の目で探した。|Ten pairs of eyes hunt one circle.'])
event('材料、そっち持ち？|Who supplies the steel?',0,'加工屋「材料まだ？」俺「加工一式って……」加工屋「見積もり、裏もあるよ」|“Where’s the steel?” “I thought it was all included.” “Flip the quote over.”',
['支給範囲を確認|Check supply terms','note','裏に四文字。材料支給。俺の仕事だった。|Four characters. Customer supplies material. That’s me.','terms'],
['在庫込みで再見積もり|Quote with stock','buy','電話口で棚を探す音がした。|I hear someone rummaging through a shelf.'],
['自社の在庫を確認|Check our stores','time','材料にも住所があった。棚の三段目。|Steel has an address. Shelf three.'])
event('昼の十二分|Twelve minutes',0,'加工屋「昼まで待てる？」横で係長が腕時計を振っている。|“Can you wait till noon?” The chief is shaking his watch.',
['別の仕事を先に回す|Resequence jobs','time','腕時計が止まっていただけだった。|Turns out his watch had stopped.'],
['相手の都合も聞く|Ask about their queue','ally','「一本だけなら夕方いける」一本でいいんだ。|“I can fit one in tonight.” One is all we need.','shop'],
['昼飯を食べる|Take lunch','rest','冷やし中華。電話も少し冷えた。|Cold noodles. The phone cools off too.'])
event('ぶとくひん|Butokuhin',1,'「ぶとくひん、手伝って」俺「武……？」平井「部品取得品。試作の分な」|“Help with the butokuhin.” “The what?” “Our shorthand for prototype parts.”',
['作業者と必要数を照合|Count with the operator','q','予備と提出分が、別の箱になった。|Spares and submissions get separate boxes.','sample'],
['箱と札を用意|Prepare labels','time','マジックのふたを探す時間も工数ですか。|Do we bill for finding the marker cap?'],
['残って記録を整理|Stay to sort records','ot','帰りのバスの本数まで数えた。ゼロ。|Counted the buses home too. Zero.'])
event('穴は二つとも合格|Both holes pass',1,'俺「ボルトが通りません」平井「合格したのは穴の何だ？」|“The bolt won’t go through.” “What exactly passed?”',
['穴の位置関係を見る|Compare alignment','q','直径は合格。二つの中心はそっぽを向いていた。|Diameters passed. The centers disagree.'],
['組付け担当を呼ぶ|Ask assembly','ally','「相手も連れてきたよ」相手部品まで来た。|“Brought a friend.” The mating part comes too.'],
['再測定を依頼|Order a recheck','buy','今度は測る項目も一緒に送った。|This time I sent the checklist too.'])
event('海を渡る赤線|Redlines overseas',2,'海外の協力先から「加工開始」の返事。同じ朝、設計から「ちょっと変更」。|Our overseas partner starts cutting. Design sends “one tiny change.”',
['変更箇所の受領を確認|Confirm revision receipt','note','「ちょっと」は図面三枚分だった。|Tiny takes three drawings.','ack'],
['影響のない箇所を先行|Release unaffected work','time','止める範囲が分かると動かせる。|Knowing what stops lets the rest go.'],
['追加工の見積もりを頼む|Price the extra work','cash','係長が「ちょっと」の値段を見て黙った。|The chief goes quiet at the price of tiny.'])
event('帰国便の荷物|Flight home',0,'韓国出張の帰り。キャリーバッグと、持ち帰る試作用の部品が机に並んでいる。|Flying home from Korea. My suitcase and prototype parts sit side by side.',
['担当と手続き・受け渡しを確認|Confirm clearance and handoff','note','書類も部品と一緒に。土産の場所は消えた。|Papers with the parts. No room for gifts.','bag'],
['会社の配送便を手配|Arrange company freight','buy','バッグが軽い。経費の封筒は重い。|Light bag. Heavy expense envelope.'],
['現地で引継ぎを頼む|Arrange a local handoff','ally','「着いたら連絡して」俺のことだった。|“Call when you land.” They meant me.'])
event('港に到着|At the port',2,'係長「着いたって！」俺「どこに？」係長「日本に！」|“It arrived!” “Where?” “Japan!”',
['開梱と納品の枠も取る|Book unpacking and delivery','note','日本から組付け場まで、あと三人必要だった。|Japan to assembly takes three more people.','crate'],
['配送枠を追加|Add a delivery slot','buy','距離より先に伝票が伸びた。|The bill grew faster than the distance.'],
['受入先と時刻を合わせる|Sync receiving times','time','倉庫の昼休みを初めて知った。|I learn when the warehouse eats.'])
event('木箱の向こう|Beyond the crate',0,'木箱を解体して部品を納品。日報には「荷受け」の欄しかない。|We break down the crate and deliver the parts. The log only says “received.”',
['応援分も実工数に入れる|Count helpers too','note','箱は消えた。時間は残した。|The box is gone. The hours stay.','hours'],
['次の箱の寸法も聞く|Ask for next crate dimensions','time','今度は入口を先に測ろう。|Next time we measure the doorway first.'],
['手を洗って帰る|Wash up and leave','rest','石けんより先に腹が鳴った。|My stomach growls before the tap runs.'])
event('赤ペン貸して|Pass the red',1,'文房具を差し出したら、平井さんが今日いちばん笑った。「当たりを見るんだよ」|I hand Hirai a pen. Biggest laugh of his day. “The contact dye, kid.”',
['転写側を見比べる|Compare transfer marks','q','赤くないところにも理由がある。|Blank patches tell a story too.','red'],
['前回の写真を探す|Find the last photo','note','平井さんの指が半分写っている。|Half the shot is Hirai’s finger.'],
['仕上げ班に同行|Shadow the fitters','ally','「黙ってる時も質問していいからな」|“You can ask even when we look busy.”'])
event('祭りの音|Festival drums',0,'森「屋上なら花火が見えるぞ」俺「去年もそう言ってた？」森「去年は面接で来た」|“Fireworks from the roof!” “Last year too?” “I was here for my interview.”',
['森と屋台へ|Go with Mori','mori','焼きそばの紅しょうがまで赤ペンに見えた。|Even pickled ginger looks like contact dye.','festival'],
['当番と交代の約束|Arrange cover','ally','来週は俺が早番だ。|Early shift for me next week.'],
['残って資料をまとめる|Stay for paperwork','ot','花火よりコピー機の音が大きい。|The copier drowns out the fireworks.'])
event('型を動かすか|Move the die?',2,'協力先「このままでは納期が……」係長「型を動かすか、人を動かすか」|“We’re slipping.” The chief turns. “Move the die or move people?”',
['別の会社に移管|Move to another shop','move','移管先「どこまで終わってます？」手帳を開く。|“How far along is it?” I open my book.','moved'],
['元の会社へ応援を出す|Send backup','buy','型はそのまま。俺の隣の席が空いた。|The die stays. The seat next to mine empties.','help'],
['客先と日程を引き直す|Renegotiate dates','deal','係長が電話の前で腕まくりした。|The chief rolls up his sleeves to dial.','date'])
event('進捗九割|Ninety percent',2,'俺「九割って、あと一割ですよね？」係長「先週もそう言ってた」|“Ninety percent means ten left?” “It did last week too.”',
['残件に担当と期限を付ける|Assign owners and dates','note','一割に六人の名前がついた。|Six names in that last ten percent.','list'],
['次のトライ枠を確保|Book another trial','buy','空き枠が一個。みんな同じ顔で狙っていた。|One slot. Everyone wanted it.'],
['自分で連絡を取り続ける|Stay on the phone','ot','声が留守電になっていく。|I start to sound like voicemail.'])
event('昨日は合った|It fit yesterday',1,'インナーの端にしわ。昨日と同じだと言う人が、三人いる。|Wrinkles on the inner panel. Three people swear nothing changed.',
['材料票を突き合わせる|Match material tickets','q','同じ規格、違うロット。まだ仮説だ。|Same grade, different lot. Still a hypothesis.','lot'],
['条件表を取り寄せる|Request trial sheets','note','「同じ」の中身がやっと届いた。|“Same” finally arrives in writing.'],
['比較用の試験を頼む|Fund a comparison trial','buy','次の一枚には目的がある。|Now the next piece has a purpose.'])
event('一個だけ|Just one',2,'「いいのが一個取れた！」検査の吉野「で、二個目は？」|“We got a good one!” Yoshino asks, “And the second?”',
['連続した結果を残す|Record consecutive results','q','一個目にだけ花丸をつけるのはやめた。|No more gold stars for just the first.','series'],
['検査の応援を頼む|Ask inspection for help','ally','物差しより先に椅子が増えた。|More chairs before more gauges.'],
['追加枠を買う|Pay for more time','buy','係長の電卓が長いため息をついた。|The chief’s calculator sighs.'])
event('工程と工程の間|Between stations',1,'前工程も次工程も確認済み。平井「その間は？」俺（工程表の罫線のとこだ）|Both stations checked. “And in between?” That thin line on the chart…',
['搬送途中の姿勢を確認|Review the travel path','q','受け渡しの瞬間を二班で見た。|Both teams watch the handoff.','path'],
['搬送担当を呼ぶ|Call the transfer lead','ally','「俺、罫線担当だったのか」|“So I’m in charge of that thin line?”'],
['合同確認を予約|Schedule a joint check','buy','予定表の罫線が一行に増えた。|The thin line gets its own row.'])
event('ラインの時計|Line time',2,'ライントライの枠が終わる。机に指摘票が三枚。壁の時計は一分進んでいる。|Trial slot ending. Three open tickets. The wall clock is a minute fast.',
['再確認の担当を決める|Assign rechecks','note','次の集合場所まで書いた。|Even the meeting point goes in.','recheck'],
['客先と優先順を決める|Agree priorities','deal','受話器の向こうも時計を見ていた。|They’re watching the clock too.'],
['残って報告書を作る|Stay to write the report','ot','時計を直す人だけが定時で帰った。|Only the clock guy went home on time.'])
event('納品の判子|Delivery stamp',2,'型の受入先から電話。「型は届いた。残件、誰に聞けばいい？」|The receiving plant calls. “The die is here. Who handles open items?”',
['現地に応援を送る|Send field support','buy','空席が一つ増えた。現地の席は一つ埋まった。|One chair empties here, one fills there.','field'],
['現地に対応を託す|Leave it to the site','site','「分かった。こっちでやる」電話の向こうで椅子が動いた。|“Okay. We’ll handle it.” Chairs scrape at the other end.','local'],
['現地と一件ずつ照合|Review every item together','review','赤い付箋が二枚、両方の手帳から消えた。|Two red tabs disappear from both notebooks.','joint'])
event('向こうの定時|Their quitting time',0,'受信した紙の端に、現地の人の手書きの時刻。うちの日報はもう締まっている。|A time scribbled on a fax from the site. Our log is already closed.',
['現地の時間も週報へ|Add site hours','note','一行足すのに、用紙を一枚作り直した。|One extra line. A whole new form.','report'],
['係長と応援を追加|Fund more support','backup','「次は最初から呼んでくれ」|“Call us sooner next time.”'],
['引き継いで休む|Hand off and rest','rest','電話番の名前を確かめてから帰った。|I check who’s on call and leave.'])
event('来週は二時間短縮|Two hours faster',2,'係長「前回は八時間」平井「誰の時計で？」机に手帳が二冊並ぶ。|“Eight hours last time.” “On whose clock?” Two notebooks hit the desk.',
['実績を見積もりに反映|Use recorded hours','estimate','通常分、残業、応援。三つの欄を作った。|Regular, overtime, backup. Three columns.','estimate'],
['次の応援枠を取る|Reserve backup','buy','予定表に人が一人増えた。|One more name on the schedule.'],
['自分の勤務記録を残す|Keep my own record','rest','俺の帰った時間は俺が覚えておく。|I’ll remember when I went home.'])
event('次の席|The next desk',1,'新しい作業服が一着。新人「赤ペンって、これですか？」手には文房具。|A crisp new uniform. “Is this the red pen?” A ballpoint in hand.',
['手帳を一緒に開く|Open the notebook together','teach','平井さんが笑った。あの日と同じ顔だ。|Hirai laughs. Just like that day.','teach'],
['森に転職の相談をする|Talk careers with Mori','mori','帰りのバスで、初めて来年の話をした。|On the bus we finally talk about next year.','leave'],
['全員で定時に帰る|Leave on time together','rest','外はまだ明るい。三人の影が長い。|Still light out. Three long shadows.','home'])
const echoes={
 1:['rev','設計「朝の照合のおかげで旧版を止められたよ」|Design: “Your revision check caught the old sheet.”','旧版の回収で予定表を書き直した。|Collecting old copies meant a new schedule.'],
 3:['strip','取っておいた帯の三工程目で、最初の跡を見つけた。|The saved strip shows the first mark at station three.','切り離す前の品がない。次の採取を頼んだ。|No strip sample. We request one next run.'],
 5:['terms','材料の手配者が分かっていた。電話は一本で済んだ。|The supply note saved a round of calls.','「材料の話は誰にした？」電話が一周して俺に戻った。|“Who discussed stock?” The call comes back to me.'],
 7:['sample','予備の箱から相手に渡せる一組が出てきた。|One matched set is ready in the spare box.','試作用の一組を借りに走った。|I run to borrow a prototype set.'],
 11:['crate','頼んでおいた応援がもう軍手をして待っていた。|The helpers I booked are already waiting.','トラックは来た。応援は今から探す。|Truck’s here. Still looking for helpers.'],
 15:['success','移管先から最初の測定表が届いた。もう俺の字より読みやすい。|First results from the new shop. Neater than my own notes.','移管先「前の会社の最後の修正、どこですか？」|New shop: “Where was the last correction made?”'],
 17:['lot','ロット別に並べると、次に比べたい二枚が見えた。|Sorted by lot, two panels stand out for comparison.','現物と材料票を結び直すところから始めた。|We match panels back to material tickets.'],
 19:['path','二班のメモに同じ時刻がある。そこから映像を見直した。|Both crews noted the same time. We replay that moment.','二班の記録を付き合わせ、受け渡しの瞬間を探した。|We match the two logs to find the handoff.'],
 21:['local','現地「昨日、こっちで引き受けた分、そっちの帳面にも載る？」|Site: “Will yesterday’s extra work show up in your book too?”','現地「連絡先が分かるだけで、こんなに早いんだな」|Site: “Just knowing who to call saves so much time.”'],
 22:['report','現地の時間を足した週報が、係長の机に広がっている。|The chief has my report with the site hours open.','現地の時間は週報にない。電話で数字を聞き直した。|No site hours in our report. We call them back.'],
 23:['red','平井さんが俺の描いた転写面のスケッチを新人に渡した。|Hirai hands my sketch of the contact marks to the rookie.','平井さんが古い見本を机に置いた。|Hirai sets an old sample on the desk.']
}
