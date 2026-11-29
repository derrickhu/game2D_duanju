#!/usr/bin/env python3
"""Automated MiniMax-H3 Hero Video Queue with Audio-Gate QA, Auto-Seed Retry & Subtitle Alignment.

Usage:
  HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 \
    .venv/bin/python tools/batch_h3_queue.py --hero jiangxubai
  # Or run multiple heroes sequentially:
    .venv/bin/python tools/batch_h3_queue.py --hero jiangxubai --hero guye --hero shenyan
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import wave
from pathlib import Path
import numpy as np

ROOT = Path("/Users/rosa/rosa_games/game2D_duanju")
ASSETS = ROOT.parent / "game_assets/duanju/assets/live_v1"
REF = ASSETS / "ref"
PROMPT_DIR = ROOT / "docs/prompt"
GAME_VID = ROOT / "minigame/videos"
QA_DIR = Path("/Users/rosa/.gemini/antigravity/brain/9f34ee5e-9a2e-4eb6-a2fb-e2c185270d58/scratch")
STATE_FILE = ASSETS / "h3_batch_progress.json"

# Each shot: (img_name, [audio_names], prompt_file, [sub_texts_for_this_shot])
EPISODES: list[dict] = [
    # ── Lu Yu remaining (h2, extra) ──
    {
        "id": "luyu_h2", "hero": "luyu",
        "shots": [
            ("kf_luyu_h2_s1_sq.jpg", ["voice_suyurou.wav", "voice_luyu.wav"], "luyu_h2_h3_s1_prompt.txt",
             ["我等了你十五年，她到底哪里好？", "她会把唯一一块酥分给陌生人，你会吗？"]),
            ("kf_luyu_h2_s2_sq.jpg", [], "luyu_h2_h3_s2_prompt.txt", []),
        ],
    },
    {
        "id": "luyu_extra", "hero": "luyu",
        "shots": [
            ("kf_luyu_extra_s1_sq.jpg", ["voice_allen.wav", "voice_luyu.wav"], "luyu_extra_h3_s1_prompt.txt",
             ["少爷，这几盒已经过期了。", "别动，过期了也是她做的。"]),
            ("kf_luyu_extra_s2_sq.jpg", [], "luyu_extra_h3_s2_prompt.txt", []),
        ],
    },
    # ── Jiang Xubai (8 episodes) ──
    {
        "id": "jiangxubai_b2", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_b2_s1_sq.jpg", ["voice_jiangxubai.wav", "voice_suwan.wav"], "jiangxubai_b2_h3_s1_prompt.txt",
             ["还好赶上了，姐姐落下的东西，我绝不会弄丢。", "傻瓜，快进来擦干。"]),
        ],
    },
    {
        "id": "jiangxubai_b3", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_b3_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_b3_h3_s1_prompt.txt",
             ["手腕再靠我一点，姐姐，", "以后你的咖啡我做一辈子。"]),
        ],
    },
    {
        "id": "jiangxubai_b4", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_b4_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_b4_h3_s1_prompt.txt",
             ["姐姐，我不想只做学弟了，", "我想光明正大牵你的手。"]),
        ],
    },
    {
        "id": "jiangxubai_b5", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_b5_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_b5_h3_s1_prompt.txt",
             ["姐姐我毕业啦，帽子给你，", "人也交给你好不好？"]),
        ],
    },
    {
        "id": "jiangxubai_h1", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_h1_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_h1_h3_s1_prompt.txt",
             ["抱歉同学，你挡到我看数据的光了，", "请让一让。"]),
            ("kf_jiangxubai_h1_s2_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_h1_h3_s2_prompt.txt",
             ["来啦姐姐，五分钟马上到！"]),
        ],
    },
    {
        "id": "jiangxubai_h2", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_h2_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_h2_h3_s1_prompt.txt",
             ["敢暗算我姐姐？", "黑客 K 的利息，你们付不起。"]),
        ],
    },
    {
        "id": "jiangxubai_extra", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_extra_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_extra_h3_s1_prompt.txt",
             ["姐姐别走，", "网上骂你的坏蛋，我全给他们端了。"]),
        ],
    },
    {
        "id": "jiangxubai_ending", "hero": "jiangxubai",
        "shots": [
            ("kf_jiangxubai_ending_s1_sq.jpg", ["voice_jiangxubai.wav"], "jiangxubai_ending_h3_s1_prompt.txt",
             ["姐姐，这辈子第一行和最后一行代码，", "都只属于你。"]),
        ],
    },
    # ── Gu Ye (9 episodes) ──
    {"id": "guye_b1", "hero": "guye", "shots": [("kf_guye_b1_s1_sq.jpg", ["voice_guye.wav"], "guye_b1_h3_s1_prompt.txt", ["老板好！", "那我免费给老板按肩拉伸行不行？"])]},
    {"id": "guye_b2", "hero": "guye", "shots": [("kf_guye_b2_s1_sq.jpg", ["voice_guye.wav"], "guye_b2_h3_s1_prompt.txt", ["铁打的老板也得吃肉，", "这块精排我护了一路，快趁热吃。"])]},
    {"id": "guye_b3", "hero": "guye", "shots": [("kf_guye_b3_s1_sq.jpg", ["voice_guye.wav"], "guye_b3_h3_s1_prompt.txt", ["早就不疼了，老板要是心疼，", "以后只准摔进我怀里。"])]},
    {"id": "guye_b4", "hero": "guye", "shots": [("kf_guye_b4_s1_sq.jpg", ["voice_guye.wav"], "guye_b4_h3_s1_prompt.txt", ["苏晚，我喜欢你！", "没听清我就再说一百遍，只说给你听。"])]},
    {"id": "guye_b5", "hero": "guye", "shots": [("kf_guye_b5_s1_sq.jpg", ["voice_guye.wav"], "guye_b5_h3_s1_prompt.txt", ["以后的每一个日出，", "我都想第一个看见你！"])]},
    {"id": "guye_h1", "hero": "guye", "shots": [("kf_guye_h1_s1_sq.jpg", ["voice_guye.wav"], "guye_h1_h3_s1_prompt.txt", ["十年没动真格了，", "敢碰我老板，你们今天运气不好。"])]},
    {"id": "guye_h2", "hero": "guye", "shots": [("kf_guye_h2_s1_sq.jpg", ["voice_guye.wav"], "guye_h2_h3_s1_prompt.txt", ["我的私教课，", "这辈子只教老板一个人！"])]},
    {"id": "guye_extra", "hero": "guye", "shots": [("kf_guye_extra_s1_sq.jpg", ["voice_guye.wav"], "guye_extra_h3_s1_prompt.txt", ["念念，哥遇到一个笑起来跟你一样甜的人，", "这次哥拼命也护得住。"])]},
    {"id": "guye_ending", "hero": "guye", "shots": [("kf_guye_ending_s1_sq.jpg", ["voice_guye.wav"], "guye_ending_h3_s1_prompt.txt", ["打过上百场硬仗没服过软，", "今天在你面前，我认输一辈子。"])]},
    # ── Shen Yan (9 episodes) ──
    {"id": "shenyan_b1", "hero": "shenyan", "shots": [("kf_shenyan_b1_s1_sq.jpg", ["voice_shenyan.wav", "voice_suwan.wav"], "shenyan_b1_h3_s1_prompt.txt", ["对方是苏氏法务团，胜算只有三成。", "三成也打。"])]},
    {"id": "shenyan_b2", "hero": "shenyan", "shots": [("kf_shenyan_b2_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_b2_h3_s1_prompt.txt", ["代理费先欠着，", "利息是今晚让我送你回家。"])]},
    {"id": "shenyan_b3", "hero": "shenyan", "shots": [("kf_shenyan_b3_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_b3_h3_s1_prompt.txt", ["连笔都抓不稳的小笨蛋，", "睡吧，剩下的我来审。"])]},
    {"id": "shenyan_b4", "hero": "shenyan", "shots": [("kf_shenyan_b4_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_b4_h3_s1_prompt.txt", ["这场终身免费的官司，", "委托人我只收你一个，签字吗？"])]},
    {"id": "shenyan_b5", "hero": "shenyan", "shots": [("kf_shenyan_b5_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_b5_h3_s1_prompt.txt", ["十年前写下的理想，", "今天人找到了，手也牵到了。"])]},
    {"id": "shenyan_h1", "hero": "shenyan", "shots": [("kf_shenyan_h1_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_h1_h3_s1_prompt.txt", ["告诉苏卫国，我的价码，", "把苏氏卖了也付不起。"])]},
    {"id": "shenyan_h2", "hero": "shenyan", "shots": [("kf_shenyan_h2_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_h2_h3_s1_prompt.txt", ["爸，你要护住的姑娘我找到了，", "这一仗儿子替你赢回来。"])]},
    {"id": "shenyan_extra", "hero": "shenyan", "shots": [("kf_shenyan_extra_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_extra_h3_s1_prompt.txt", ["我喜欢你，", "证据确凿，永不上诉。"])]},
    {"id": "shenyan_ending", "hero": "shenyan", "shots": [("kf_shenyan_ending_s1_sq.jpg", ["voice_shenyan.wav"], "shenyan_ending_h3_s1_prompt.txt", ["往后余生我只替你一人辩护，", "苏总，请落笔吧。"])]},
    # ── Qin Shuo (9 episodes) ──
    {"id": "qinye_b1", "hero": "qinye", "shots": [("kf_qinye_b1_s1_sq.jpg", ["voice_qinye.wav"], "qinye_b1_h3_s1_prompt.txt", ["站亮堂地儿去，", "看得见你人，我修车才安心。"])]},
    {"id": "qinye_b2", "hero": "qinye", "shots": [("kf_qinye_b2_s1_sq.jpg", ["voice_qinye.wav"], "qinye_b2_h3_s1_prompt.txt", ["手伸过来抱紧腰，", "摔着半根毫毛我可赔不起！"])]},
    {"id": "qinye_b3", "hero": "qinye", "shots": [("kf_qinye_b3_s1_sq.jpg", ["voice_qinye.wav"], "qinye_b3_h3_s1_prompt.txt", ["明天看台第一排留给你了，", "全场只准看我的车，别看别人。"])]},
    {"id": "qinye_b4", "hero": "qinye", "shots": [("kf_qinye_b4_s1_sq.jpg", ["voice_qinye.wav"], "qinye_b4_h3_s1_prompt.txt", ["冠军归你，人也归你！", "镜头那边十万人，我一眼都不看，就看你！"])]},
    {"id": "qinye_b5", "hero": "qinye", "shots": [("kf_qinye_b5_s1_sq.jpg", ["voice_qinye.wav"], "qinye_b5_h3_s1_prompt.txt", ["整座城的灯今晚为你亮着，", "但我心跳比这满城灯火还吵。"])]},
    {"id": "qinye_h1", "hero": "qinye", "shots": [("kf_qinye_h1_s1_sq.jpg", ["voice_qinye.wav"], "qinye_h1_h3_s1_prompt.txt", ["少蹭，我的副驾焊死了，", "这辈子只坐苏晚一个人。"])]},
    {"id": "qinye_h2", "hero": "qinye", "shots": [("kf_qinye_h2_s1_sq.jpg", ["voice_qinye.wav"], "qinye_h2_h3_s1_prompt.txt", ["敢动她的刹车线？", "这笔账，我替她百倍讨回来。"])]},
    {"id": "qinye_extra", "hero": "qinye", "shots": [("kf_qinye_extra_s1_sq.jpg", ["voice_qinye.wav"], "qinye_extra_h3_s1_prompt.txt", ["阿哲，我回赛道拿冠军了，", "这次副驾上的人，我拿命护着。"])]},
    {"id": "qinye_ending", "hero": "qinye", "shots": [("kf_qinye_ending_s1_sq.jpg", ["voice_qinye.wav"], "qinye_ending_h3_s1_prompt.txt", ["跑了这么多年弯路，", "秦朔唯一的终点线，一直是你。"])]},
    # ── Xu Zhiheng (9 episodes) ──
    {"id": "xuzhiheng_b1", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_b1_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_b1_h3_s1_prompt.txt", ["忍一下，要是疼就抓紧我的袖子，", "不丢人。"])]},
    {"id": "xuzhiheng_b2", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_b2_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_b2_h3_s1_prompt.txt", ["自己开的医嘱总得亲自盯着落实，", "来，张嘴。"])]},
    {"id": "xuzhiheng_b3", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_b3_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_b3_h3_s1_prompt.txt", ["重点保护家属优先，", "看着你吃饱，比我睡两小时还解乏。"])]},
    {"id": "xuzhiheng_b4", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_b4_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_b4_h3_s1_prompt.txt", ["见过太多聚散，只有你让我生出贪心，", "把我留下好不好？"])]},
    {"id": "xuzhiheng_b5", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_b5_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_b5_h3_s1_prompt.txt", ["那颗最亮的小星刻了你的名字，", "你看，它在，我也一直在。"])]},
    {"id": "xuzhiheng_h1", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_h1_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_h1_h3_s1_prompt.txt", ["血库调过来太慢，她等不起，抽我的，", "半个字都不准告诉她。"])]},
    {"id": "xuzhiheng_h2", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_h2_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_h2_h3_s1_prompt.txt", ["在楼梯间伸手推她下去的时候，", "苏小姐想过她有多疼吗？"])]},
    {"id": "xuzhiheng_extra", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_extra_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_extra_h3_s1_prompt.txt", ["苏晚，", "做我女朋友好不好？"])]},
    {"id": "xuzhiheng_ending", "hero": "xuzhiheng", "shots": [("kf_xuzhiheng_ending_s1_sq.jpg", ["voice_xuzhiheng.wav"], "xuzhiheng_ending_h3_s1_prompt.txt", ["别哭呀，听见了吗？", "每一下都在说，想娶苏晚回家。"])]},
    # ── Zhou Yining (9 episodes) ──
    {"id": "zhouyining_b1", "hero": "zhouyining", "shots": [("kf_zhouyining_b1_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_b1_h3_s1_prompt.txt", ["是你？先暖一暖，", "就算你忘了我，我也慢慢等你想起来。"])]},
    {"id": "zhouyining_b2", "hero": "zhouyining", "shots": [("kf_zhouyining_b2_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_b2_h3_s1_prompt.txt", ["全网踩我的时候只有你信我，", "往后我的歌，只唱给你一个人听。"])]},
    {"id": "zhouyining_b3", "hero": "zhouyining", "shots": [("kf_zhouyining_b3_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_b3_h3_s1_prompt.txt", ["抓到啦，苏大老板，", "现在到底是谁心跳超速了？"])]},
    {"id": "zhouyining_b4", "hero": "zhouyining", "shots": [("kf_zhouyining_b4_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_b4_h3_s1_prompt.txt", ["不装了，我恋爱了，", "最后这一句，我只要你接。"])]},
    {"id": "zhouyining_b5", "hero": "zhouyining", "shots": [("kf_zhouyining_b5_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_b5_h3_s1_prompt.txt", ["今晚观众只有你，", "不准坐台下，得坐在我身边。"])]},
    {"id": "zhouyining_h1", "hero": "zhouyining", "shots": [("kf_zhouyining_h1_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_h1_h3_s1_prompt.txt", ["不熟，别碰，", "我老板看见会不高兴。"])]},
    {"id": "zhouyining_h2", "hero": "zhouyining", "shots": [("kf_zhouyining_h2_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_h2_h3_s1_prompt.txt", ["我是来唱歌的，", "不陪酒。"])]},
    {"id": "zhouyining_extra", "hero": "zhouyining", "shots": [("kf_zhouyining_extra_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_extra_h3_s1_prompt.txt", ["低调不了，", "被拍到正好省得我官宣了。"])]},
    {"id": "zhouyining_ending", "hero": "zhouyining", "shots": [("kf_zhouyining_ending_s1_sq.jpg", ["voice_zhouyining.wav"], "zhouyining_ending_h3_s1_prompt.txt", ["三年前你让我别停，", "我一路走到顶峰，就是为了今天向你求婚。"])]},
    # ── Huo Tingchen (9 episodes) ──
    {"id": "huotingchen_b1", "hero": "huotingchen", "shots": [("kf_huotingchen_b1_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_b1_h3_s1_prompt.txt", ["赌一个月，要是我输了，", "你做的甜品我全包，一口不剩。"])]},
    {"id": "huotingchen_b2", "hero": "huotingchen", "shots": [("kf_huotingchen_b2_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_b2_h3_s1_prompt.txt", ["商战十年你是第一个赢我的人，", "赢家得赏脸让我请顿晚饭。"])]},
    {"id": "huotingchen_b3", "hero": "huotingchen", "shots": [("kf_huotingchen_b3_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_b3_h3_s1_prompt.txt", ["公事签完了苏总，今晚旋转餐厅，", "只谈风月不谈生意。"])]},
    {"id": "huotingchen_b4", "hero": "huotingchen", "shots": [("kf_huotingchen_b4_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_b4_h3_s1_prompt.txt", ["输给苏晚一次不够，", "我想心甘情愿再输一辈子。"])]},
    {"id": "huotingchen_b5", "hero": "huotingchen", "shots": [("kf_huotingchen_b5_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_b5_h3_s1_prompt.txt", ["冷就靠紧点，整片极光我都包下了，", "你不靠着我看就亏本了。"])]},
    {"id": "huotingchen_h1", "hero": "huotingchen", "shots": [("kf_huotingchen_h1_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_h1_h3_s1_prompt.txt", ["霍家女主人的位置我已经留好了，", "姓苏，谁敢拦试试看。"])]},
    {"id": "huotingchen_h2", "hero": "huotingchen", "shots": [("kf_huotingchen_h2_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_h2_h3_s1_prompt.txt", ["动用离岸资金全数截下来，", "她要赢就得赢得干干净净，不准漏半个字。"])]},
    {"id": "huotingchen_extra", "hero": "huotingchen", "shots": [("kf_huotingchen_extra_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_extra_h3_s1_prompt.txt", ["怎么追女总裁显得不土，", "在线等，急。"])]},
    {"id": "huotingchen_ending", "hero": "huotingchen", "shots": [("kf_huotingchen_ending_s1_sq.jpg", ["voice_huotingchen.wav"], "huotingchen_ending_h3_s1_prompt.txt", ["这次不是商业并购，", "是我把全部身家捧来向你求婚，准不准？"])]},
    # ── Fu Jingshen (8 episodes) ──
    {"id": "fujingshen_b1", "hero": "fujingshen", "shots": [("kf_fujingshen_b1_s1_sq.jpg", ["voice_fujingshen.wav", "voice_suwan.wav"], "fujingshen_b1_h3_s1_prompt.txt", ["离开苏家，你苏晚什么都不是。", "记住你今天的话。"])]},
    {"id": "fujingshen_b2", "hero": "fujingshen", "shots": [("kf_fujingshen_b2_s1_sq.jpg", ["voice_fujingshen.wav", "voice_suwan.wav"], "fujingshen_b2_h3_s1_prompt.txt", ["闹够了就回来认个错，我还能养着你。", "十倍赔偿刷卡，慢走不送！"])]},
    {"id": "fujingshen_b3", "hero": "fujingshen", "shots": [("kf_fujingshen_b3_s1_sq.jpg", ["voice_fujingshen.wav"], "fujingshen_b3_h3_s1_prompt.txt", ["原来我从来没有", "真正看懂过她。"])]},
    {"id": "fujingshen_b4", "hero": "fujingshen", "shots": [("kf_fujingshen_b4_s1_sq.jpg", ["voice_fujingshen.wav"], "fujingshen_b4_h3_s1_prompt.txt", ["晚晚我被她骗了，我全都知道错了，", "求你回头看我一眼好不好？"])]},
    {"id": "fujingshen_b5", "hero": "fujingshen", "shots": [("kf_fujingshen_b5_s1_sq.jpg", ["voice_suwan.wav"], "fujingshen_b5_h3_s1_prompt.txt", ["傅景辞，我早就不恨你了，", "但也一点都不爱你了。"])]},
    {"id": "fujingshen_h1", "hero": "fujingshen", "shots": [("kf_fujingshen_h1_s1_sq.jpg", ["voice_fujingshen.wav"], "fujingshen_h1_h3_s1_prompt.txt", ["以前她做给我吃我没珍惜，", "现在花钱排队，好歹还能尝到一点她的味道。"])]},
    {"id": "fujingshen_h2", "hero": "fujingshen", "shots": [("kf_fujingshen_h2_s1_sq.jpg", ["voice_fujingshen.wav"], "fujingshen_h2_h3_s1_prompt.txt", ["早就退婚了，我欠苏晚一个迟到三年的公道，", "哪怕搭上声誉也得还清。"])]},
    {"id": "fujingshen_alt", "hero": "fujingshen", "shots": [("kf_fujingshen_alt_s1_sq.jpg", ["voice_suwan.wav"], "fujingshen_alt_h3_s1_prompt.txt", ["这枚脏了的戒指早该扔了，", "傅少爷喜欢怀旧，自己下去捞吧！"])]},
]


def analyze_audio(mp4: Path) -> tuple[float, float, float, float]:
    """Return (duration, max_db, speech_start, speech_end) on 0.1s windows."""
    wav = Path("/tmp") / f"_qa_{mp4.stem}.wav"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp4), "-vn", "-ac", "1", "-ar", "16000", str(wav)], check=True)
    with wave.open(str(wav), "rb") as wf:
        sr = wf.getframerate()
        pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    dur = len(pcm) / max(sr, 1)
    step = sr // 10
    dbs = []
    for idx in range(0, len(pcm), step):
        c = pcm[idx : idx + step]
        if len(c):
            dbs.append(float(20.0 * np.log10(np.sqrt(np.mean(c * c)) + 1e-9)))
    wav.unlink(missing_ok=True)
    if not dbs:
        return dur, -99.0, 0.2, max(1.0, dur - 0.3)
    max_db = max(dbs)
    active = [i for i, db in enumerate(dbs) if db > max(-30.0, max_db - 14.0)]
    if not active:
        return dur, max_db, 0.2, max(1.0, dur - 0.3)
    s_start = max(0.1, active[0] * 0.1)
    s_end = min(dur - 0.1, (active[-1] + 2) * 0.1)
    return dur, max_db, s_start, max(s_start + 1.2, s_end)


def auto_subs_for_shot(lines: list[str], s_start: float, s_end: float, time_offset: float) -> list[list]:
    if not lines:
        return []
    total_chars = max(1, sum(len(x) for x in lines))
    span = max(1.4, s_end - s_start)
    out = []
    cur = s_start
    for i, ln in enumerate(lines):
        w = span * (len(ln) / total_chars)
        nxt = s_end if i == len(lines) - 1 else cur + w
        out.append([round(time_offset + cur, 2), round(time_offset + max(cur + 0.8, nxt - 0.05), 2), ln])
        cur = nxt
    return out


def load_state() -> dict:
    if STATE_FILE.is_file():
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    return {"completed": []}


def save_state(st: dict) -> None:
    STATE_FILE.write_text(json.dumps(st, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hero", action="append", default=[], help="Filter hero id(s); omit for all")
    ap.add_argument("--only", action="append", default=[], help="Filter specific episode id(s)")
    ap.add_argument("--steps", type=int, default=14)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    state = load_state()
    done_set = set(state.get("completed", []))

    queue = [
        ep for ep in EPISODES
        if (not args.hero or ep["hero"] in args.hero)
        and (not args.only or ep["id"] in args.only)
    ]
    print(f"Queue loaded: {len(queue)} episodes (steps={args.steps})", flush=True)

    for ep in queue:
        eid = ep["id"]
        out_sub = ASSETS / f"{eid}_h3_sub.mp4"
        out_game = GAME_VID / f"{eid}.mp4"
        if eid in done_set and out_sub.is_file() and out_game.is_file() and not args.force:
            print(f"[SKIP] {eid} already completed & verified.", flush=True)
            continue

        print(f"\n==================== [{eid}] ====================", flush=True)
        shot_paths: list[Path] = []
        all_subs: list[list] = []
        cum_offset = 0.0
        fade = 0.38

        for s_idx, (img_name, aud_names, p_name, sub_lines) in enumerate(ep["shots"], start=1):
            shot_mp4 = ASSETS / f"{eid}_h3_s{s_idx}.mp4"
            need_speech = len(aud_names) > 0 and len(sub_lines) > 0

            # Reuse existing shot if already valid (e.g. luyu_h2_h3_s1 generated just before)
            valid_existing = False
            if shot_mp4.is_file() and shot_mp4.stat().st_size > 100_000 and not args.force:
                dur, max_db, s0, s1 = analyze_audio(shot_mp4)
                if (not need_speech) or max_db >= -26.0:
                    print(f"  [REUSE] {shot_mp4.name}: dur={dur:.2f}s max_db={max_db:.1f}dB", flush=True)
                    valid_existing = True

            if not valid_existing:
                seeds = [42, 108, 2026]
                passed = False
                for attempt, seed in enumerate(seeds, start=1):
                    cmd = [
                        sys.executable, str(ROOT / "tools/h3_video.py"),
                        "--mode", "ref2va",
                        "--image", str(REF / img_name),
                    ]
                    for a in aud_names:
                        cmd += ["--audio", str(REF / a)]
                    cmd += [
                        "--prompt-file", str(PROMPT_DIR / p_name),
                        "--aspect-ratio", "9:16",
                        "--duration", "5",
                        "--steps", str(args.steps),
                        "--seed", str(seed),
                        "--fast", "--force",
                        "--output", str(shot_mp4),
                    ]
                    print(f"  [RUN] {shot_mp4.name} attempt={attempt} seed={seed}...", flush=True)
                    rc = subprocess.run(cmd).returncode
                    if rc != 0 or not shot_mp4.is_file():
                        print(f"  [WARN] {shot_mp4.name} failed (rc={rc}), retrying...", flush=True)
                        continue
                    dur, max_db, s0, s1 = analyze_audio(shot_mp4)
                    print(f"  [AUDIO-QA] {shot_mp4.name}: dur={dur:.2f}s peak_rms={max_db:.1f}dB window=[{s0:.1f}s..{s1:.1f}s]", flush=True)
                    if need_speech and max_db < -26.5:
                        print(f"  [RETRY] Speech too quiet ({max_db:.1f}dB < -26.5dB), regenerating with new seed!", flush=True)
                        continue
                    passed = True
                    break
                if not passed:
                    print(f"  [ERROR] {eid} shot {s_idx} failed after {len(seeds)} seeds!", file=sys.stderr, flush=True)
                    return 1

            dur, max_db, s0, s1 = analyze_audio(shot_mp4)
            all_subs.extend(auto_subs_for_shot(sub_lines, s0, s1, cum_offset))
            shot_paths.append(shot_mp4)
            cum_offset += (dur - fade) if s_idx < len(ep["shots"]) else dur

        # Assemble subtitled episode + game MP4 + QA contact sheet
        asm_cmd = [
            str(ROOT / ".venv/bin/python"), str(ROOT / "tools/assemble_hero_ep.py"),
            "--id", eid,
            "--fade", str(fade),
        ]
        for sp in shot_paths:
            asm_cmd += ["--shot", str(sp)]
        asm_cmd += [
            "--subs", json.dumps(all_subs, ensure_ascii=False),
            "--out-sub", str(out_sub),
            "--out-game", str(out_game),
            "--qa-dir", str(QA_DIR),
        ]
        subprocess.run(asm_cmd, check=True)

        if eid not in done_set:
            done_set.add(eid)
            state["completed"] = sorted(done_set)
            save_state(state)
        print(f"🎉 [DONE] {eid} -> {out_game.name}", flush=True)

    return 0


if __name__ == "__main__":
    sys.exit(main())
