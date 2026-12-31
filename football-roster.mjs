// Original gameplay ratings, not EA ratings or measurements of real athletes.
export const ratingLabels={pace:'速度',control:'控球',passing:'传球',finishing:'射门',defending:'防守',strength:'身体',endurance:'耐力',positioning:'跑位',keeping:'扑救'};
const make=(name,reference,number,position,foot,style,values,home)=>({name,reference,number,position,foot,style,ratings:Object.fromEntries(Object.keys(ratingLabels).map((k,i)=>[k,values[i]])),home});
export const teams=[{name:'巴伐利亚雄狮',formation:'4-2-3-1',era:'2013 拜仁参考',players:[
make('曼努·诺登','诺伊尔',1,'GK','右','出击型门将',[68,65,84,20,35,85,78,88,93],[-48,0]),
make('菲利克斯·岚','拉姆',21,'RB','右','稳健边卫',[82,86,89,52,91,68,92,88,15],[-30,25]),
make('杰罗·博格','博阿滕',17,'CB','右','快速出球中卫',[81,66,79,40,88,91,80,84,15],[-34,8]),
make('丹尼·科斯塔','丹特',4,'CB','左','禁区屏障',[68,65,75,38,89,90,79,86,15],[-34,-8]),
make('大卫·阿尔登','阿拉巴',27,'LB','左','往返边卫',[89,84,84,69,82,76,92,84,15],[-30,-25]),
make('哈维·马尔顿','哈维·马丁内斯',8,'DM','右','中场屏障',[65,72,81,58,92,92,88,87,15],[-15,8]),
make('巴斯·施泰恩','施魏因施泰格',31,'CM','右','节奏指挥官',[68,83,93,78,83,84,91,90,15],[-15,-8]),
make('阿伦·罗温','罗本',10,'RW','左','内切终结者',[94,94,84,91,35,64,78,93,15],[8,25]),
make('弗兰·里昂','里贝里',7,'LW','右','边路创造者',[92,96,91,83,40,67,85,90,15],[8,-25]),
make('马里奥·曼德','曼朱基奇',9,'ST','右','强力支点',[77,77,70,87,53,93,89,92,15],[19,0]),
make('托马斯·米勒','穆勒',25,'AM','右','空当猎手',[82,82,85,88,52,76,94,97,15],[4,0])]},
{name:'马德里王冠',formation:'4-3-3',era:'2014 皇马参考',players:[
make('伊克·卡斯特','卡西利亚斯',1,'GK','左','反应型门将',[61,53,72,18,28,74,73,89,94],[-48,0]),
make('丹尼·卡瓦','卡瓦哈尔',15,'RB','右','冲刺边卫',[86,79,80,50,83,78,93,83,15],[-30,25]),
make('塞尔吉·拉蒙','拉莫斯',4,'CB','右','侵略型中卫',[80,74,79,66,92,90,88,89,15],[-34,8]),
make('拉斐·瓦伦','瓦拉内',2,'CB','右','回追中卫',[89,65,74,38,87,86,82,84,15],[-34,-8]),
make('法比·科恩','科恩特朗',5,'LB','左','均衡边卫',[82,78,78,57,83,73,85,81,15],[-30,-25]),
make('萨米·凯恩','赫迪拉',6,'DM','右','覆盖型后腰',[69,72,79,62,88,87,92,86,15],[-16,0]),
make('卢卡·莫林','莫德里奇',19,'CM','右','中场魔术师',[78,93,95,75,78,72,90,93,15],[-6,10]),
make('安赫尔·迪洛','迪马利亚',22,'CM','左','推进与创造',[91,91,92,78,72,70,91,89,15],[0,-11]),
make('加雷·贝恩','贝尔',11,'RW','左','高速重炮',[97,87,84,90,52,86,83,89,15],[9,23]),
make('卡里姆·本泽尔','本泽马',9,'ST','右','串联中锋',[80,88,85,90,32,81,83,94,15],[19,0]),
make('克里斯·罗纳','C罗',7,'LW','右','全能终结者',[95,92,83,97,32,87,90,97,15],[9,-23])]}];
export function overall(p){const r=p.ratings;const weights=p.position==='GK'?{keeping:.65,positioning:.2,passing:.1,strength:.05}:['CB','DM','RB','LB'].includes(p.position)?{defending:.4,strength:.2,pace:.15,passing:.15,endurance:.1}:['CM','AM'].includes(p.position)?{passing:.35,control:.25,positioning:.2,endurance:.1,finishing:.1}:{finishing:.3,control:.25,pace:.2,positioning:.2,passing:.05};return Math.round(Object.entries(weights).reduce((v,[k,w])=>v+r[k]*w,0));}
export function ability(p,key){return p.ratings?.[key]??75;}
export function runSpeed(p,sprint){return(sprint?6.5+ability(p,'pace')*.032:4.4+ability(p,'pace')*.022)*(p.keeper?.9:1);}
export function tackleRange(p){return 1.3+ability(p,'defending')*.012;}
