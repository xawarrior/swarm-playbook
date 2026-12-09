Tor 洋葱站实测结果（2026-12-09 23:50 更新，Asia/Kuala_Lumpur）
================================================================
方法：沙箱内 Tor 出口实测（已确认走 Tor 网络），逐站请求验证；
地址均取自官方或权威页面（Ahmia 官网自报、dark.fail 明网自报、
维基百科条目），无凭记忆拼凑。

----------------------------------------------------------------
一、真实且能用（9 个）
----------------------------------------------------------------

1. Ahmia（洋葱搜索引擎）
   juhanurmihxlp77nkq76byazcldy2hlmovfu2epvl5ankdibsot4csyd.onion
   HTTP 200，页面正常，标题 "Ahmia — Search Tor Hidden Services"。

2. Tor Project 官网
   2gzyxa5ihm7nsggfxnu52rck2vv4rvmdlkiu3zzui5du4xyclen53wid.onion
   HTTP 200，标题 "Tor Project — Anonymity Online"。

3. Archive.today 洋葱镜像
   archiveiya74codqgiixo33q62qlrqtkgmcitqx5u2oeqnmn5bpcbiyd.onion
   HTTP 200，标题 "Webpage archive"。

4. Proton Mail 洋葱版
   protonmailrmez3lotccipshtkleegetolb73fuirgj7r4o4vfu7ozyd.onion
   HTTP 200（http 301 跳 https 后正常），
   标题 "Proton: Privacy by default"。

5. keys.openpgp.org 洋葱版
   zkaan2xfbuxia2wpf7ofnkbz6r5zdbbvxbunvp5g2iebopbfc4iqmbad.onion
   HTTP 200。最实用：验 PGP 签名时可直接从洋葱端拉公钥。

6. DuckDuckGo 洋葱版
   duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion
   HTTP 200，洋葱端搜索入口正常。

7. BBC 新闻镜像
   bbcnewsd73hkzno2ini43t4gblxvycyac5aw4gnv7t2rccijh7745uqd.onion
   HTTP 200，标题 "BBC - Home"。

8. Blockchair（区块链浏览器）
   blkchairbknpn73cfjhevhla7rkp4ed5gg2knctvv7it4lioy22defid.onion
   HTTP 200，标题 "Blockchair"。

9. Riseup 邮箱
   vww6ybal4bd7szmgncyruucpgfkqahzddi37ktceo3ah7ngmcopnpyyd.onion
   HTTP 200，收发验证邮件的备选。

----------------------------------------------------------------
二、在线但有门槛（2 个）
----------------------------------------------------------------

10. Exploit.in（俄语技术论坛）
    exploitivzcm5dawzhe6c32bbylyggbjvh5dyvsvb5lkuz5ptmunkmqd.onion
    HTTP 200，但先弹 "Verify Humanity" 人机验证页，过了验证才能进。

11. Dread（类 Reddit 讨论区）
    dreadytofatroptsdj6io7l3xptbet6onoyno2yv7jicoxknyazubrad.onion
    洋葱服务本身活着（http 301 跳 https），但 https 页面反复超时
    打不开，疑似过载或防护，当前进不去。

----------------------------------------------------------------
三、连不上（3 个）
----------------------------------------------------------------

12. dark.fail 洋葱版
    darkfailenbsdla5mal2mxn2uz66od5vtzd5qozslagrfzachha3f3id.onion
    连接被拒（服务不可达）。已从明网拉到其 PGP 签名的 mirrors.txt，
    签名文件确认洋葱地址未变——是临时故障不是跑路。明网站点正常。

13. RuTracker 洋葱版
    torrentsru5dbmqszbdinnz7cjiubxsjngq52qij6ih3fmp3gn7hwqqd.onion
    http/https 均不通，该地址来自维基百科，疑似已过期换新。

14. Pirate Bay 洋葱版
    piratebayo3klnzokct3wt5yyxb2vpebbuyjl7m623iaxmqhsd52coid.onion
    http/https 均不通，当前不可达。

（另：g66ol3eb5ujdckzqqfmjsbpdjufmjd5nsgdipvxmsh7rckzlhywlzlqd.onion
在 dark.fail 清单中已官方标注 Offline，实测确实不通，未计入。）

----------------------------------------------------------------
使用提醒
----------------------------------------------------------------
- 洋葱地址容易被仿冒，使用前先在 dark.fail（明网）或官方公告
  （PGP 签名）核对一遍，方法见《洋葱站清单与PGP核验指南》。
- 仅限学习与授权研究用途。
