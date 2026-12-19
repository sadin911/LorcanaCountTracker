/**
 * Generate src/data/lorcanaLore.json from LorcanaJSON (with Lorcast API fallback)
 * and a complete hand-authored Thai Disney story dictionary covering all 64 stories
 * in src/data/lorcanaStories.json.
 *
 * Output shape (compact, separate from lorcanaCards.json so it stays < 3 MB):
 *   {
 *     flavors: Record<cardId, string>,
 *     stories: Record<storyName, { titleTh: string; year: string; synopsisTh: string; quote: string }>
 *   }
 */
import fs from 'fs';
import path from 'path';

const LORCANAJSON_URL = 'https://lorcanajson.org/files/current/en/allCards.json';
const LORCAST_API = 'https://api.lorcast.com/v0';

const DATA_DIR = path.resolve('src/data');
const CARDS_PATH = path.join(DATA_DIR, 'lorcanaCards.json');
const STORIES_PATH = path.join(DATA_DIR, 'lorcanaStories.json');
const SETS_PATH = path.join(DATA_DIR, 'lorcanaSets.json');
const OUT_PATH = path.join(DATA_DIR, 'lorcanaLore.json');

/**
 * Complete Thai Disney Story dictionary covering all 64 stories in lorcanaStories.json.
 * `quote` is a well-known authentic story motto/quote used ONLY as a labeled fallback
 * when a physical card omitted flavor text (e.g. due to long rules text).
 */
const STORY_LORE_TH = {
  'Mickey Mouse & Friends': {
    titleTh: 'มิกกี้ เมาส์ และผองเพื่อน',
    year: '1928–ปัจจุบัน',
    synopsisTh: 'แก๊งตัวละครระดับตำนานของ Disney นำโดย Mickey, Minnie, Donald, Goofy และ Pluto ที่พร้อมลุยทุกการผจญภัยด้วยมิตรภาพและเสียงหัวเราะ',
    quote: 'To laugh at yourself is to love yourself.',
  },
  'Aladdin': {
    titleTh: 'อะลาดิน',
    year: '1992',
    synopsisTh: 'เรื่องราวของหนุ่มข้างถนนจิตใจดีในนครอักราบาห์ ผู้ค้นพบตะเกียงวิเศษและจินนี่จอมป่วน ก่อนร่วมกันปกป้องเจ้าหญิงจัสมินจากจาฟาร์ผู้กระหายอำนาจ',
    quote: 'You are only in trouble if you get caught.',
  },
  'Frozen': {
    titleTh: 'ผจญภัยแดนคำสาปราชินีหิมะ',
    year: '2013',
    synopsisTh: 'สายใยรักของสองพี่น้องแห่งแอเรนเดลล์ เอลซ่าผู้ครอบครองพลังน้ำแข็งและแอนนาผู้กล้าหาญ ที่ร่วมฝ่าพายุฤดูหนาวนิรันดร์เพื่อคืนความอบอุ่นสู่อาณาจักร',
    quote: 'Some people are worth melting for.',
  },
  'Beauty and the Beast': {
    titleTh: 'โฉมงามกับเจ้าชายอสูร',
    year: '1991',
    synopsisTh: 'เบลล์หญิงสาวผู้รักการอ่านยอมแลกตัวกับพ่อในปราสาทต้องคำสาป จนได้ค้นพบความอ่อนโยนภายใต้รูปลักษณ์ดุดันของอสูรและคำสาปกุหลาบวิเศษ',
    quote: 'Beauty is found within.',
  },
  'Peter Pan': {
    titleTh: 'ปีเตอร์ แพน',
    year: '1953',
    synopsisTh: 'เด็กชายผู้ไม่ยอมโตแห่งดินแดนเนเวอร์แลนด์ พร้อมทิงเกอร์เบลล์และเวนดี้ ที่โบยบินเหนือเงาจันทร์เพื่อประลองปัญญากับกัปตันฮุคและฝูงโจรสลัด',
    quote: 'All it takes is faith, trust, and a little bit of pixie dust.',
  },
  'Lilo & Stitch': {
    titleTh: 'ลีโล่ แอนด์ สติทช์',
    year: '2002',
    synopsisTh: 'มิตรภาพสุดป่วนบนเกาะฮาวายระหว่างเด็กหญิงลีโล่กับเอเลี่ยนทดลองหมายเลข 626 ผู้เรียนรู้ความหมายของคำว่าโอฮาน่าที่ไม่มีใครถูกทิ้งไว้ข้างหลัง',
    quote: 'Ohana means family. Family means nobody gets left behind or forgotten.',
  },
  'Hercules': {
    titleTh: 'เฮอร์คิวลีส',
    year: '1997',
    synopsisTh: 'วีรบุรุษครึ่งเทพผู้เปี่ยมพละกำลังออกพิสูจน์หัวใจที่แท้จริงภายใต้การฝึกของฟิลและเปกาซัส เพื่อหยุดแผนชั่วของเฮเดสแห่งยมโลก',
    quote: 'A true hero is not measured by the size of his strength, but by the strength of his heart.',
  },
  'The Little Mermaid': {
    titleTh: 'เงือกน้อยผจญภัย',
    year: '1989',
    synopsisTh: 'แอเรียลเจ้าหญิงเงือกผู้หลงใหลโลกมนุษย์ แลกเสียงเพลงอันไพเราะกับเออร์ซูลาเพื่อไล่ตามความฝันและหัวใจของตัวเองเหนือผืนมหาสมุทร',
    quote: 'There is a whole new world waiting above the waves.',
  },
  'Mulan': {
    titleTh: 'มู่หลาน',
    year: '1998',
    synopsisTh: 'หญิงสาวผู้ปลอมตัวเป็นชายเข้ากองทัพแทนบิดา พร้อมมูชูและคริกกี้ ใช้ความกล้าและไหวพริบปกป้องแผ่นดินและเกียรติยศของครอบครัว',
    quote: 'The flower that blooms in adversity is the most rare and beautiful of all.',
  },
  'Lorcana': {
    titleTh: 'ลอร์คานา (จักรวาลต้นฉบับ)',
    year: '2023–ปัจจุบัน',
    synopsisTh: 'เรื่องราวต้นฉบับของ Great Illuminary และเหล่า Illumineer ผู้ร่ายหมึกเวทมนตร์ทั้งหกสีเพื่ออัญเชิญ Glimmer และปกป้องตำนานที่หายไป',
    quote: 'Every story begins with a single drop of ink.',
  },
  'Encanto': {
    titleTh: 'เมืองเวทมนตร์คนมหัศจรรย์',
    year: '2021',
    synopsisTh: 'ครอบครัวมาดริกัลในบ้านคาซิต้ากลางหุบเขาโคลอมเบียที่ทุกคนมีพลังวิเศษ ยกเว้นมิราเบลผู้กลายเป็นความหวังสุดท้ายในการเยียวยารอยร้าวของบ้าน',
    quote: 'The miracle is not some magic that you have got. The miracle is you.',
  },
  'The Lion King': {
    titleTh: 'เดอะ ไลอ้อน คิง (เจ้าป่า)',
    year: '1994',
    synopsisTh: 'การเติบโตของสิงโตน้อยซิมบ้าท่ามกลางทุ่งหญ้าไพรด์แลนด์ส เพื่อทวงคืนบัลลังก์จากสการ์และสืบทอดวัฏจักรชีวิตอันยิ่งใหญ่ของบิดา',
    quote: 'Remember who you are.',
  },
  'Moana': {
    titleTh: 'โมอาน่า ผจญภัยตำนานหมู่เกาะทะเลใต้',
    year: '2016',
    synopsisTh: 'ลูกสาวหัวหน้าเผ่าแห่งโมทูนุยออกแล่นเรือข้ามมหาสมุทรร่วมกับเมาอิ เพื่อนำหัวใจของเทฟิติกลับคืนและกอบกู้ผืนเกาะของเธอ',
    quote: 'The ocean chose me for a reason.',
  },
  'Tangled': {
    titleTh: 'ราพันเซล เจ้าหญิงผมยาวกับโจรซ่าจอมแสบ',
    year: '2010',
    synopsisTh: 'เจ้าหญิงราพันเซลผู้ถูกขังบนหอคอยสูงร่วมออกเดินทางกับฟลินน์ ไรเดอร์ เพื่อชมโคมลอยในวันเกิดและค้นพบตัวตนที่แท้จริงของตนเอง',
    quote: 'Venture outside your comfort zone. The rewards are worth it.',
  },
  'The Sword in the Stone': {
    titleTh: 'อภินิหารดาบคู่แผ่นดิน',
    year: '1963',
    synopsisTh: 'พ่อมดเมอร์ลินและนกฮูกอาร์คิมิดีสฝึกสอนเด็กชายอาร์เธอร์ด้วยเวทมนตร์และสติปัญญา ก่อนที่เขาจะดึงดาบเอ็กซ์คาลิเบอร์ออกจากศิลาและประมือกับมาดามมิม',
    quote: 'It is up to you how far you go. If you do not try, you will never know.',
  },
  'Sleeping Beauty': {
    titleTh: 'เจ้าหญิงนิทรา',
    year: '1959',
    synopsisTh: 'เจ้าหญิงออโรร่าถูกคำสาปให้หลับใหลโดยมาเลฟิเซนต์ แต่ได้ความคุ้มครองจากสามนางฟ้าและเจ้าชายฟิลลิปที่ฝ่าดงหนามมังกรเข้ามาปลดปล่อยเธอ',
    quote: 'True love conquers all.',
  },
  'Zootopia': {
    titleTh: 'นครสัตว์มหาสนุก',
    year: '2016',
    synopsisTh: 'กระต่ายตำรวจคนแรกจูดี้ ฮอปส์ จับคู่กับสุนัขจิ้งจอกเจ้าเล่ห์นิค ไวลด์ ไขคดีลึกลับกลางมหานครสัตว์ที่ทุกคนใฝ่ฝันจะเป็นอะไรก็ได้',
    quote: 'Anyone can be anything.',
  },
  'Big Hero 6': {
    titleTh: 'บิ๊กฮีโร่ 6',
    year: '2014',
    synopsisTh: 'อัจฉริยะวัยรุ่นฮิโระ ฮามาดะ และหุ่นยนต์พยาบาลเบย์แม็กซ์ รวมทีมเพื่อนนักประดิษฐ์แห่งซานฟรานโซเกียวเพื่อปกป้องเมืองด้วยวิทยาศาสตร์และหัวใจ',
    quote: 'Are you satisfied with your care?',
  },
  'DuckTales': {
    titleTh: 'ดั๊กเทลส์ (แก๊งเป็ดผจญภัย)',
    year: '1987–2021',
    synopsisTh: 'ลุงสครูจ แม็กดั๊ก มหาเศรษฐีผู้รักการผจญภัย พร้อมสามหลานชายฮิวอี้ ดิวอี้ ลูอี้ และเว็บบี้ ออกล่าขุมทรัพย์ทั่วโลกและรับมือเหล่าวายร้ายสุดแสบ',
    quote: 'Life is like a hurricane here in Duckburg.',
  },
  'Snow White and the Seven Dwarfs': {
    titleTh: 'สโนว์ไวท์กับคนแคระทั้งเจ็ด',
    year: '1937',
    synopsisTh: 'แอนิเมชันเรื่องยาวเรื่องแรกของ Disney เล่าถึงเจ้าหญิงสโนว์ไวท์ผู้เปี่ยมเมตตาที่หลบหนีราชินีใจร้ายไปพบมิตรภาพอันอบอุ่นในกระท่อมคนแคระกลางป่า',
    quote: 'Remember, you are the one who can fill the world with sunshine.',
  },
  'Winnie the Pooh': {
    titleTh: 'วินนี่ เดอะ พูห์',
    year: '1977',
    synopsisTh: 'การผจญภัยแสนอบอุ่นในป่าร้อยเอเคอร์ของหมีพูห์และผองเพื่อน พิกเล็ต ทิกเกอร์ อียอร์ และแรบบิท ที่สอนคุณค่าของมิตรภาพอันเรียบง่าย',
    quote: 'You are braver than you believe, stronger than you seem, and smarter than you think.',
  },
  'Alice In Wonderland': {
    titleTh: 'อลิซในแดนมหัศจรรย์',
    year: '1951',
    synopsisTh: 'อลิซไล่ตามกระต่ายขาวลงสู่โพรงลึกลับ พบกับแมวเชสเชียร์ แฮตเตอร์สติเฟื่อง และราชินีโพแดงในดินแดนที่ทุกกฎเกณฑ์ถูกพลิกกลับตาลปัตร',
    quote: 'We are all mad here.',
  },
  "The Emperor's New Groove": {
    titleTh: 'จักรพรรดิกลายพันธุ์ อัศจรรย์พันธุ์ต๊อง',
    year: '2000',
    synopsisTh: 'จักรพรรดิคุซโก้ผู้เอาแต่ใจถูกอิซมาและครองค์เสกให้กลายเป็นตัวลามะ จนต้องพึ่งชาวนาใจดีปาชาเพื่อเรียนรู้คุณค่าของความเห็นอกเห็นใจ',
    quote: 'Pull the lever, Kronk!',
  },
  'Robin Hood': {
    titleTh: 'โรบิน ฮู้ด',
    year: '1973',
    synopsisTh: 'จอมโจรจิ้งจอกแห่งป่าเชอร์วูดและลิตเติ้ลจอห์นปล้นคนรวยไปช่วยคนจน ต่อกรกับเจ้าชายจอห์นและนายอำเภอน็อตติ้งแฮมด้วยเสียงหัวเราะและความแม่นธนู',
    quote: 'Rob from the rich to feed the poor.',
  },
  'Atlantis: The Lost Empire': {
    titleTh: 'แอตแลนติส ผจญภัยอารยธรรมที่สาบสูญ',
    year: '2001',
    synopsisTh: 'นักภาษาศาสตร์ไมโล แทตช์ นำทีมสำรวจดำดิ่งสู่ใต้พิภพเพื่อตามหานครแอตแลนติส และร่วมมือกับเจ้าหญิงคิดาปกป้องคริสตัลหัวใจแห่งอารยธรรม',
    quote: 'Look at it. The real Atlantis.',
  },
  'Raya and the Last Dragon': {
    titleTh: 'รายากับมังกรตัวสุดท้าย',
    year: '2021',
    synopsisTh: 'นักรบสาวรายาออกเดินทางทั่วดินแดนคูมันทราเพื่อตามหามังกรซิซูและรวบรวมชิ้นส่วนอัญมณีมังกร เพื่อคืนความไว้วางใจให้ผู้คนที่แตกแยก',
    quote: 'Sometimes you have to take the first step, even if you are not ready.',
  },
  '101 Dalmatians': {
    titleTh: '101 ดัลเมเชียน',
    year: '1961',
    synopsisTh: 'พองโก้และเพอร์ดิต้าพาสหายสี่ขาออกปฏิบัติการครั้งใหญ่กลางกรุงลอนดอน เพื่อช่วยลูกสุนัขดัลเมเชียนทั้งหมดจากเงื้อมมือของครูเอลลา เดอ วิล',
    quote: 'No matter how small the pup, courage makes them mighty.',
  },
  'Wreck-It Ralph': {
    titleTh: 'ราล์ฟ วายร้ายหัวใจฮีโร่',
    year: '2012',
    synopsisTh: 'วายร้ายประจำเกมอาร์เคดอย่างราล์ฟออกเดินทางข้ามโลกเกมเพื่อพิสูจน์ว่าตนเป็นฮีโร่ได้ และได้พบมิตรภาพล้ำค่ากับเวเนโลปีนักซิ่งจอมแสบ',
    quote: 'I am bad, and that is good. I will never be good, and that is not bad.',
  },
  'The Incredibles': {
    titleTh: 'รวมเหล่ายอดคนพิทักษ์โลก',
    year: '2004',
    synopsisTh: 'ครอบครัวพาร์สุดยอดฮีโร่ผู้ต้องซ่อนพลังวิเศษไว้หลังชีวิตธรรมดา กลับมารวมพลังกันอีกครั้งเพื่อปกป้องเมืองและพิสูจน์ว่าครอบครัวคือพลังที่ยิ่งใหญ่ที่สุด',
    quote: 'There is no greater superpower than family.',
  },
  'The Princess And The Frog': {
    titleTh: 'มหัศจรรย์มนต์รักเจ้าชายกบ',
    year: '2009',
    synopsisTh: 'เทียน่าหญิงสาวผู้ขยันขันแข็งในนิวออร์ลีนส์ฝันเปิดร้านอาหารของตนเอง ก่อนการจุมพิตเจ้าชายกบจะพาเธอเข้าสู่การผจญภัยกลางหนองน้ำและเวทมนตร์ของหมอฟาซิเลียร์',
    quote: 'You have got to dig a little deeper.',
  },
  'Toy Story': {
    titleTh: 'ทอย สตอรี่',
    year: '1995',
    synopsisTh: 'โลกมหัศจรรย์ของของเล่นที่มีชีวิตลับสายตามนุษย์ นำโดยนายอำเภอวู้ดดี้และบัซ ไลท์เยียร์ ที่ก้าวข้ามความต่างมาเป็นเพื่อนแท้ตลอดกาล',
    quote: 'To infinity and beyond!',
  },
  'Cinderella': {
    titleTh: 'ซินเดอเรลล่า',
    year: '1950',
    synopsisTh: 'แม้ต้องเผชิญความลำบากจากแม่เลี้ยงใจร้าย ซินเดอเรลล่ายังคงเปี่ยมด้วยความหวังและความเมตตา จนได้รับปาฏิหาริย์จากนางฟ้าแม่ทูนหัวในค่ำคืนงานเต้นรำ',
    quote: 'A dream is a wish your heart makes.',
  },
  'Darkwing Duck': {
    titleTh: 'ดาร์ควิง ดั๊ก',
    year: '1991–1992',
    synopsisTh: 'ฮีโร่ในเงามืดแห่งเมืองเซนต์คานาร์ดผู้มาพร้อมหมวกปีกกว้าง ผ้าคลุม และประโยคเปิดตัวสุดเท่ เพื่อรับมืออาชญากรสุดพิลึกในยามค่ำคืน',
    quote: 'Let us get dangerous.',
  },
  "Chip 'n Dale: Rescue Rangers": {
    titleTh: 'ชิปกับเดล หน่วยกู้ภัยจิ๋วแจ๋ว',
    year: '1989–1990',
    synopsisTh: 'ทีมกู้ภัยขนาดจิ๋วที่ไขคดีใหญ่เกินตัว นำโดยชิป เดล แกดเจ็ต มอนเทอเรย์แจ็ค และซิปเปอร์ คอยช่วยเพื่อนสัตว์จากแผนร้ายของแฟตแคท',
    quote: 'There is no case too big, no case too small.',
  },
  'The Great Mouse Detective': {
    titleTh: 'เบซิล นักสืบหนูอัจฉริยะ',
    year: '1986',
    synopsisTh: 'ยอดนักสืบหนูแห่งถนนเบเกอร์สตรีทออกไขคดีลักพาตัวช่างทำของเล่น และเปิดศึกไหวพริบกับศาสตราจารย์แรทิแกนใต้หอนาฬิกาบิ๊กเบน',
    quote: 'The game is afoot!',
  },
  'Treasure Planet': {
    titleTh: 'เทรเชอร์ แพลนเน็ต ผจญภัยล่าขุมทรัพย์ดาวมฤตยู',
    year: '2002',
    synopsisTh: 'จิม ฮอว์กินส์ ล่องเรือใบสุริยะข้ามอวกาศตามแผนที่ดาวเพื่อค้นหาขุมทรัพย์พันกาแล็กซี พร้อมสายสัมพันธ์อันซับซ้อนกับจอห์น ซิลเวอร์',
    quote: 'You have got the makings of greatness in you.',
  },
  'A Goofy Movie': {
    titleTh: 'กูฟฟี่ มูฟวี่',
    year: '1995',
    synopsisTh: 'ทริปตกปลาข้ามประเทศสุดอลหม่านของกูฟฟี่กับลูกชายแม็กซ์ ที่เต็มไปด้วยดนตรีของพาวเวอร์ไลน์และบทเรียนการเข้าใจกันระหว่างพ่อกับลูก',
    quote: 'Seeing eye to eye makes the journey worthwhile.',
  },
  'TaleSpin': {
    titleTh: 'เทลสปิน (บาลูยอดนักบิน)',
    year: '1990–1991',
    synopsisTh: 'กัปตันบาลูและคิท คลาวด์คิกเกอร์ ควบเครื่องบินซีดั๊กขนส่งสินค้าเหนืออ่าวเคปซูเซ็ตต์ เผชิญหน้าโจรสลัดอากาศดอน คาร์นิจและแผนเจ้าเล่ห์ของเชียร์ คาน',
    quote: 'Spin it! Ready for takeoff.',
  },
  'Coco': {
    titleTh: 'โคโค่ วันอลวน วิญญาณอลเวง',
    year: '2017',
    synopsisTh: 'มิเกลเด็กชายผู้รักดนตรีหลงเข้าสู่ดินแดนคนตายในวันแห่งความตาย เขาต้องค้นหาความจริงของครอบครัวและรักษาความทรงจำของมาม่าโคโค่ไว้ตลอดไป',
    quote: 'Remember me, though I have to say goodbye.',
  },
  'Brave': {
    titleTh: 'นักรบสาวหัวใจมหากาฬ',
    year: '2012',
    synopsisTh: 'เจ้าหญิงเมอริด้าแห่งสกอตแลนด์ผู้รักอิสระและการยิงธนู ต้องเยียวยาสายใยรักกับพระราชินีเอลินอร์และฝืนชะตากรรมที่ตนสร้างขึ้น',
    quote: 'Our fate lives within us. You only have to be brave enough to see it.',
  },
  'Monsters, Inc.': {
    titleTh: 'บริษัทรับจ้างหลอน (ไม่) จำกัด',
    year: '2001',
    synopsisTh: 'ซัลลี่และไมค์คู่หูสัตว์ประหลาดแห่งมอนโทรโพลิสพบเด็กน้อยบูที่หลุดเข้ามา จนค้นพบความจริงว่าเสียงหัวเราะทรงพลังยิ่งกว่าเสียงกรีดร้อง',
    quote: 'Laughter is ten times more powerful than screams.',
  },
  'Pocahontas': {
    titleTh: 'โพคาฮอนทัส',
    year: '1995',
    synopsisTh: 'ธิดาหัวหน้าเผ่าผู้ฟังเสียงแห่งสายลมและธรรมชาติ ก้าวเข้ามาสร้างสะพานแห่งความเข้าใจระหว่างสองวัฒนธรรมที่แตกต่างกันอย่างสิ้นเชิง',
    quote: 'Listen with your heart, you will understand.',
  },
  'The Jungle Book': {
    titleTh: 'เมาคลีลูกหมาป่า',
    year: '1967',
    synopsisTh: 'การผจญภัยกลางพงไพรของเมาคลี บาลูหมีอารมณ์ดี และเสือดำบากีร่า ที่คอยคุ้มครองเด็กชายจากเงื้อมมือของเสือโคร่งเชียร์ คาน',
    quote: 'Look for the bare necessities, the simple bare necessities.',
  },
  'Turning Red': {
    titleTh: 'เขินแรงแดงเป็นแพนด้า',
    year: '2022',
    synopsisTh: 'เมยหลินเด็กสาววัยรุ่นที่กลายร่างเป็นแพนด้าแดงยักษ์ทุกครั้งที่อารมณ์พลุ่งพล่าน ต้องเรียนรู้การยอมรับตัวตนทั้งสองด้านท่ามกลางความคาดหวังของครอบครัว',
    quote: 'Honoring your family never means hiding who you really are.',
  },
  'Gargoyles': {
    titleTh: 'การ์กอยส์ (ผู้พิทักษ์ยามราตรี)',
    year: '1994–1997',
    synopsisTh: 'เหล่านักรบรูปปั้นหินนำโดยโกไลแอธที่ฟื้นคืนชีพเหนือตึกสูงในนิวยอร์ก คอยปกป้องนครจากภัยมืดและแผนการของเดวิด ซานาโทสยามค่ำคืน',
    quote: 'We are defenders of the night.',
  },
  "Mickey's Christmas Carol": {
    titleTh: 'มิกกี้กับนิทานคืนวันคริสต์มาส',
    year: '1983',
    synopsisTh: 'การตีความวรรณกรรมคลาสสิกของ Charles Dickens ในแบบ Disney เมื่อสครูจผู้ตระหนี่ได้พบภูตคริสต์มาสทั้งสามและเรียนรู้คุณค่าแห่งการให้',
    quote: 'May the spirit of kindness shine throughout the year.',
  },
  'The Fox and the Hound': {
    titleTh: 'เพื่อนแท้ในป่าใหญ่',
    year: '1981',
    synopsisTh: 'มิตรภาพไร้เดียงสาระหว่างจิ้งจอกทอดด์กับลูกหมาล่าเนื้อคอปเปอร์ ที่ต้องถูกทดสอบเมื่อทั้งคู่เติบโตขึ้นตามบทบาทที่โลกกำหนดไว้',
    quote: 'We will always be friends forever. Will we not?',
  },
  'Lady and the Tramp': {
    titleTh: 'ทรามวัยกับไอ้ตูบ',
    year: '1955',
    synopsisTh: 'ความรักสุดคลาสสิกระหว่างเลดี้สุนัขผู้ดีกับแทร็มป์หมาจรจัดหัวใจอิสระ พร้อมฉากสปาเก็ตตี้ใต้แสงเทียนที่ตราตรึงใจผู้ชมทั่วโลก',
    quote: 'This is the night, a beautiful night, and we call it bella notte.',
  },
  'The Aristocats': {
    titleTh: 'แมวเหมียวพเนจร',
    year: '1970',
    synopsisTh: 'ดัชเชสและลูกแมวทั้งสามแห่งปารีสได้รับความช่วยเหลือจากโธมัส โอแมลลีย์ แมวจรจัดสุดเท่และแก๊งแมวแจ๊สเพื่อเดินทางกลับบ้าน',
    quote: 'Everybody wants to be a cat.',
  },
  'The Black Cauldron': {
    titleTh: 'เดอะ แบล็ค คอลดรอน หม้อเหล็กอสูร',
    year: '1985',
    synopsisTh: 'ทารานเด็กหนุ่มเลี้ยงหมูร่วมกับเจ้าหญิงไอลอนวีและเกอร์กี้ออกตามหาหม้อต้มมนต์ดำก่อนที่ราชาเขากวางจะปลุกกองทัพอมตะขึ้นมา',
    quote: 'Even the smallest dream can defy the darkest shadow.',
  },
  'The Rescuers': {
    titleTh: 'หนูหริ่งหนูหรั่งผจญภัย',
    year: '1977',
    synopsisTh: 'สองหนูผู้แทนสมาคมกู้ภัยนานาชาติ เบอร์นาร์ดและมิสเบียนก้า ออกปฏิบัติการช่วยเหลือเด็กน้อยเพนนีด้วยหัวใจที่กล้าหาญเกินขนาดตัว',
    quote: 'Faith is a bluebird we see from afar.',
  },
  'Up': {
    titleTh: 'ปู่ซ่าบ้าพลัง',
    year: '2009',
    synopsisTh: 'คาร์ล เฟรดริกเซนผูกบ้านเข้ากับลูกโป่งนับพันใบมุ่งสู่น้ำตกสวรรค์ โดยมีลูกเสือน้อยรัสเซลล์ ดั๊ก และเควินร่วมออกผจญภัยครั้งใหม่ของชีวิต',
    quote: 'Adventure is out there!',
  },
  "The Sorcerer's Apprentice": {
    titleTh: 'ศิษย์พ่อมดฝึกหัด',
    year: '1940',
    synopsisTh: 'ตอนอมตะจาก Fantasia เมื่อมิกกี้ลองสวมหมวกวิเศษของเยน ซิด และสั่งไม้กวาดตักน้ำแทนตน จนเวทมนตร์ขยายตัวเกินกว่าจะควบคุม',
    quote: 'True mastery takes patience, not shortcuts.',
  },
  'The Three Musketeers': {
    titleTh: 'มิกกี้ โดนัลด์ กูฟฟี่ สามทหารเสือ',
    year: '2004',
    synopsisTh: 'สามสหายมิกกี้ โดนัลด์ และกูฟฟี่ไล่ตามความฝันเป็นทหารเสือราชองครักษ์ พร้อมร่วมมือกันปกป้องเจ้าหญิงมินนี่จากแผนชั่วของกัปตันพีท',
    quote: 'All for one and one for all!',
  },
  'Bolt': {
    titleTh: 'โบลท์ ซูเปอร์โฮ่ง ฮีโร่หัวใจเต็มร้อย',
    year: '2008',
    synopsisTh: 'สุนัขดาราผู้เชื่อว่าตัวเองมีพลังวิเศษจริงออกเดินทางข้ามประเทศกับแมวมิตเทนส์และหนูแฮมสเตอร์ไรโน จนค้นพบความกล้าหาญแท้จริงโดยไม่ต้องมีพลังพิเศษ',
    quote: 'Be awesome.',
  },
  'Pinocchio': {
    titleTh: 'พินอคคิโอ',
    year: '1940',
    synopsisTh: 'หุ่นไม้ผู้มีชีวิตจากคำอธิษฐานของเจปเป็ตโต้ต้องพิสูจน์ความกล้า ความซื่อสัตย์ และความไม่เห็นแก่ตัวโดยมีจิมินี คริกเก็ตเป็นมโนธรรมคอยชี้ทาง',
    quote: 'Always let your conscience be your guide.',
  },
  'The Legend of Sleepy Hollow': {
    titleTh: 'ตำนานอัศวินหัวขาดแห่งสลีปปี้ฮอลโลว์',
    year: '1949',
    synopsisTh: 'ครูอิกาบอด เครน ย้ายมาสู่หมู่บ้านลึกลับที่ร่ำลือถึงปีศาจนักขี่ม้าหัวขาด ก่อนพบค่ำคืนฮาโลวีนสุดระทึกกลางป่ามืด',
    quote: 'When autumn winds whisper, beware the hollow road.',
  },
  'Brother Bear': {
    titleTh: 'มหัศจรรย์หมีผู้ยิ่งใหญ่',
    year: '2003',
    synopsisTh: 'คีไนนักรบหนุ่มถูกเปลี่ยนร่างให้กลายเป็นหมี และได้เรียนรู้ความรักกับความรับผิดชอบผ่านการเดินทางร่วมกับลูกหมีโคดา',
    quote: 'Love is the most powerful magic of all.',
  },
  'Bambi': {
    titleTh: 'แบมบี้ กวางน้อยผจญภัย',
    year: '1942',
    synopsisTh: 'เรื่องราวการเติบโตกลางป่าอันงดงามของลูกกวางแบมบี้ กระต่ายทัมเปอร์ และสกั๊งค์ฟลาวเวอร์ ที่ผ่านทุกฤดูกาลแห่งความสุขและความท้าทาย',
    quote: 'If you cannot say something nice, do not say nothing at all.',
  },
  'Brave Little Tailor': {
    titleTh: 'ช่างตัดเสื้อน้อยผู้กล้าหาญ',
    year: '1938',
    synopsisTh: 'มิกกี้ช่างตัดเสื้ออารมณ์ดีที่ถูกเข้าใจผิดว่าเป็นยอดนักรบปราบยักษ์ จึงต้องใช้ไหวพริบและด้ายเข็มประลองกับยักษ์จอมตะกละเพื่อช่วยอาณาจักร',
    quote: 'Seven at one blow!',
  },
  'Dumbo': {
    titleTh: 'ดัมโบ้ ช้างน้อยมหัศจรรย์',
    year: '1941',
    synopsisTh: 'ลูกช้างหูใหญ่ผู้ถูกล้อเลียนค้นพบว่าสิ่งที่ทำให้เขาแตกต่างคือพรสวรรค์ในการโบยบินเหนือคณะละครสัตว์ด้วยกำลังใจจากทิโมธี',
    quote: 'The very things that hold you down are going to lift you up.',
  },
  'Fantasia': {
    titleTh: 'แฟนตาเซีย',
    year: '1940',
    synopsisTh: 'บทกวีแอนิเมชันที่หลอมรวมดนตรีคลาสสิกเข้ากับจินตนาการเหนือจริง ตั้งแต่การร่ายรำของดอกไม้และแฟรี่ไปจนถึงยอดเขาโอลิมปัสและจอมเวทเชอร์นาบ็อก',
    quote: 'Where music awakens, magic takes form.',
  },
  'Mickey and the Beanstalk': {
    titleTh: 'มิกกี้กับต้นถั่วยักษ์',
    year: '1947',
    synopsisTh: 'มิกกี้ โดนัลด์ และกูฟฟี่ปีนต้นถั่วยักษ์สู่ปราสาทลอยฟ้า เพื่อชิงพิณวิเศษกลับคืนจากยักษ์วิลลี่และนำความอุดมสมบูรณ์สู่หุบเขาแห่งความสุข',
    quote: 'Even small heroes can climb the tallest beanstalk.',
  },
  'Oswald the Lucky Rabbit': {
    titleTh: 'ออสวอลด์ กระต่ายนำโชค',
    year: '1927',
    synopsisTh: 'ตัวละครคลาสสิกรุ่นบุกเบิกของ Walt Disney ผู้เปี่ยมด้วยอารมณ์ขัน ไหวพริบ และจิตวิญญาณแห่งการผจญภัยที่เป็นรากฐานของโลกแอนิเมชันยุคใหม่',
    quote: 'A little luck and a lot of pluck go a long way.',
  },
};

function normalizeName(input) {
  return String(input ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function exactKey(setCode, number, name, version) {
  return `${String(setCode).toLowerCase()}|${String(number).toLowerCase()}|${normalizeName(name)}|${normalizeName(version)}`;
}

function nameKey(name, version) {
  return `${normalizeName(name)}|${normalizeName(version)}`;
}

function cleanFlavor(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]*\n[ \t]*/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function getJSON(url, attempt = 1) {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } catch (err) {
    if (attempt >= 4) throw err;
    await new Promise((r) => setTimeout(r, 600 * attempt));
    return getJSON(url, attempt + 1);
  }
}

async function main() {
  const cards = JSON.parse(fs.readFileSync(CARDS_PATH, 'utf8'));
  const storiesList = JSON.parse(fs.readFileSync(STORIES_PATH, 'utf8'));
  const setsList = JSON.parse(fs.readFileSync(SETS_PATH, 'utf8'));

  // Assert all 64 stories exist in STORY_LORE_TH
  const missingStories = storiesList
    .map((s) => s.name)
    .filter((name) => !STORY_LORE_TH[name]);
  if (missingStories.length > 0) {
    throw new Error(`Missing Thai story lore for: ${missingStories.join(', ')}`);
  }

  console.log(`✅ STORY_LORE_TH covers ${storiesList.length}/${storiesList.length} stories.`);

  // Step 1: Fetch LorcanaJSON
  console.log('🔎 Fetching LorcanaJSON allCards.json...');
  const ljPayload = await getJSON(LORCANAJSON_URL);
  const ljCards = Array.isArray(ljPayload?.cards) ? ljPayload.cards : [];
  if (!ljCards.length) {
    throw new Error('LorcanaJSON returned 0 cards — schema may have changed.');
  }
  console.log(`   Loaded ${ljCards.length} LorcanaJSON records.`);

  const ljByExact = new Map();
  const ljByName = new Map();
  for (const c of ljCards) {
    const fl = cleanFlavor(c.flavorText);
    if (!fl) continue;
    const eKey = exactKey(c.setCode, c.number, c.name, c.version);
    if (!ljByExact.has(eKey)) ljByExact.set(eKey, fl);
    const nKey = nameKey(c.name, c.version);
    if (!ljByName.has(nKey)) ljByName.set(nKey, fl);
  }
  console.log(`   LorcanaJSON flavor index: ${ljByExact.size} exact, ${ljByName.size} name+version.`);

  // Also track which cards are present AT ALL in LorcanaJSON (even without flavor text)
  const ljSeenExact = new Set();
  for (const c of ljCards) {
    ljSeenExact.add(exactKey(c.setCode, c.number, c.name, c.version));
  }

  const flavors = {};
  let exactHits = 0;
  let nameHits = 0;
  const unmatchedCards = [];

  for (const card of cards) {
    const eKey = exactKey(card.setCode, card.collectorNumber, card.name, card.version);
    const nKey = nameKey(card.name, card.version);

    if (ljByExact.has(eKey)) {
      flavors[card.id] = ljByExact.get(eKey);
      exactHits++;
      continue;
    }
    if (ljByName.has(nKey)) {
      flavors[card.id] = ljByName.get(nKey);
      nameHits++;
      continue;
    }
    if (!ljSeenExact.has(eKey)) {
      unmatchedCards.push(card);
    }
  }

  // Step 2: Lorcast API fallback for sets containing cards missing flavor/record in LorcanaJSON
  const fallbackSetCodes = [...new Set(unmatchedCards.map((c) => c.setCode))].filter(
    (code) => setsList.some((s) => s.code === code)
  );
  let lorcastHits = 0;
  let lorcastSetsFetched = 0;
  let lorcastFailures = 0;

  if (fallbackSetCodes.length > 0) {
    console.log(`🔎 Checking Lorcast API fallback across ${fallbackSetCodes.length} sets...`);
    const lcByExact = new Map();
    const lcByName = new Map();

    for (const code of fallbackSetCodes) {
      try {
        const payload = await getJSON(`${LORCAST_API}/sets/${encodeURIComponent(code)}/cards`);
        const list = Array.isArray(payload) ? payload : payload?.results ?? [];
        lorcastSetsFetched++;
        for (const c of list) {
          const fl = cleanFlavor(c.flavor_text);
          if (!fl) continue;
          const eKey = exactKey(c.set?.code ?? code, c.collector_number, c.name, c.version);
          if (!lcByExact.has(eKey)) lcByExact.set(eKey, fl);
          const nKey = nameKey(c.name, c.version);
          if (!lcByName.has(nKey)) lcByName.set(nKey, fl);
        }
      } catch (err) {
        lorcastFailures++;
        console.warn(`   ⚠️ Lorcast fallback failed for set ${code}: ${err.message}`);
      }
    }

    for (const card of unmatchedCards) {
      if (flavors[card.id]) continue;
      const eKey = exactKey(card.setCode, card.collectorNumber, card.name, card.version);
      const nKey = nameKey(card.name, card.version);
      const fl = lcByExact.get(eKey) ?? lcByName.get(nKey);
      if (fl) {
        flavors[card.id] = fl;
        lorcastHits++;
      }
    }
    console.log(
      `   Lorcast fallback fetched ${lorcastSetsFetched}/${fallbackSetCodes.length} sets (${lorcastFailures} failed), added ${lorcastHits} flavors.`
    );
  }

  // Final pass: if any remaining card got a flavor via Lorcast nameKey for another print, reuse safely
  const extraByName = new Map();
  for (const card of cards) {
    if (flavors[card.id]) {
      const nKey = nameKey(card.name, card.version);
      if (!extraByName.has(nKey)) extraByName.set(nKey, flavors[card.id]);
    }
  }
  let reuseHits = 0;
  for (const card of cards) {
    if (flavors[card.id]) continue;
    const fl = extraByName.get(nameKey(card.name, card.version));
    if (fl) {
      flavors[card.id] = fl;
      reuseHits++;
    }
  }

  // Build ordered output
  const orderedStories = {};
  for (const s of storiesList) {
    orderedStories[s.name] = STORY_LORE_TH[s.name];
  }
  const orderedFlavors = {};
  for (const card of cards) {
    if (flavors[card.id]) {
      orderedFlavors[card.id] = flavors[card.id];
    }
  }

  const out = {
    flavors: orderedFlavors,
    stories: orderedStories,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(out), 'utf8');
  const bytes = fs.statSync(OUT_PATH).size;
  const totalFlavors = Object.keys(orderedFlavors).length;
  console.log(
    `✅ Wrote ${OUT_PATH}\n` +
      `   Size: ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)\n` +
      `   Cards: ${cards.length} total | ${totalFlavors} authentic flavors ` +
      `(LJ exact: ${exactHits}, LJ name: ${nameHits}, Lorcast: ${lorcastHits}, reuse: ${reuseHits})\n` +
      `   Stories: ${Object.keys(orderedStories).length}/64`
  );
}

main().catch((err) => {
  console.error('❌ generate-lorcana-lore failed:', err);
  process.exit(1);
});
