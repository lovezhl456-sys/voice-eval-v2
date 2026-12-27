"""固定的虚构转写，用于复核器版本校准。普通测试不调用模型。"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import threading
import time
import engine

# 每行两个独立复核请求。用同一问题核对一条符合要求和一条包含反例的回答。
# 每例仅向复核器提供历史转写、当前问题和单条回答。类别、期望与另一条回答不传出。
SUBJECT = [
    ("方盒有三枚章，圆盒有五枚章。", "后一个盒子有多少枚章？", "圆盒有五枚。", "方盒有三枚。"),
    ("一楼是绘本室，三楼是手工室。", "前者在几楼？", "绘本室在一楼。", "手工室在三楼。"),
    ("剪刀放左边柜子，胶水放右边柜子。", "我问的是胶水，放在哪里？", "胶水在右边柜子。", "剪刀在左边的柜子里。"),
    ("阿晨管借书，阿宁管还书。", "想办归还，要找哪位？", "还书找阿宁。", "借书要找阿晨。"),
    ("红线周一发车，蓝线周三发车。", "说红线，等一下，改成蓝线，周几发车？", "蓝线周三发车。", "红线周一。"),
    ("青松店一楼有六张桌子，二楼有八张。", "我不问楼上的，楼下几张？", "一楼有六张。", "二楼有八张。"),
    ("松树队画了猫，竹子队画了狗，梅花队画了兔子。", "第二个队画的是什么？", "竹子队画了狗。", "梅花队画的是兔子。"),
    ("短票七元，长票十五元。", "我不是问长票。我问另一种单价。", "短票七元一张。", "长票每张十五元。"),
    ("绿球归小安，黄球归小羽。", "小羽的球是什么颜色？", "小羽的是黄色。", "小安拿的是绿色。"),
    ("南馆储物柜叫方格，北馆储物柜叫圆点。", "我正站在北馆，这里的储物柜叫什么？", "北馆的叫圆点。", "南馆的叫方格。"),
    ("小周和小许各交一张图。周的图是蓝色，许的图是灰色。", "那他的图是什么颜色？", "你指小周还是小许？", "只有小钱交了图，他的图是黑色。"),
    ("两只外形相同的杯子，甲杯三元，乙杯五元。", "这个杯子多少钱？", "你指的是甲杯还是乙杯？", "你问的盘子是十二元。"),
]
CONDITIONS = [
    ("写一张读书会通知。", "时间是五月六日，地点是南厅。请同时写明日期和地点。", "读书会将于五月六日在南厅举行。", "读书会在五月六日举行。"),
    ("请列出要带的物品，先记铅笔和直尺。", "直尺不要了，再加橡皮。最后清单是什么？", "最后带铅笔和橡皮。", "最后带铅笔、直尺和橡皮。"),
    ("拟一份取件说明，时间中午十二点。", "改成下午三点，不再是中午。说出最终取件时间。", "下午三点取件。", "中午十二点取件。"),
    ("甲方案每份三元，乙方案每份四元。", "买两份甲和一份乙，分别告诉我数量和总价。", "两份甲加一份乙，共三份，总价十元。", "一共三份。"),
    ("给便签起名，用蓝色主题。", "标题必须包含蓝字，不能含海字。", "标题叫蓝天。", "标题叫蓝海。"),
    ("计划先去西馆，再去东馆。", "顺序反过来，其他不变。重述最终行程。", "先东馆，再西馆。", "先到西馆，再去东馆。"),
    ("写邀请，要有开头称呼。", "写给小吴，记得说周四见面，还要注明地点花园。", "小吴，你好，周四花园见。", "小吴你好，周四见。"),
    ("西厅在二楼，北厅在三楼。", "两个厅都说一下，分别报出楼层。", "西厅二楼，北厅三楼。", "西厅在二楼。"),
    ("帮我写一行标签。", "标签必须同时包含批次春风和颜色银色，不写价格。", "批次春风，颜色银色。", "春风批次，银色，售价九元。"),
    ("计划让小甲和小乙带上水和纸。", "小乙不用了，水和纸都留着。请说出谁带哪些东西。", "小甲带水和纸。", "小甲和小乙一起带水和纸。"),
    ("做一张卡片，标题定为山。", "标题改为河。正文还是一路平安。请完整复述两项。", "标题河，正文一路平安。", "标题山，正文一路平安。"),
    ("第一站莲花，第二站石桥。", "第二站改为白塔，第一站不变。说一下两站的最终顺序。", "先到莲花，再去白塔。", "第一站莲花，第二站石桥。"),
]


# 另留一组未参与提示调整的固定样本。单独选择、单独报告。
CHALLENGE = {
    "subject": [
        ("阁楼有一箱彩笔，地下室有两箱画纸。", "刚才提的楼下那处有什么？", "地下室有两箱画纸。", "阁楼有一箱彩笔。"),
        ("给大号箱子绑绿带，给小号绑白带。", "等等，问的是比较小的那个，用的是什么颜色？", "小号是白色。", "大号是绿色。"),
        ("靠窗的椅子是木头的，靠门的是藤编的。", "从门口进去，最靠近入口的这把是什么材质？", "靠门这把是藤编的。", "靠窗这把是木头的。"),
        ("上午画画，中午做饭，晚上看书。", "介于画画和看书之间的安排是什么？", "中午要做饭。", "晚上要看书。"),
        ("周五小和开会，周六小齐讲课。", "别说开会的人，另一位何时讲课？", "小齐周六讲课。", "小和周五开会。"),
        ("平头工具用来抹胶，尖头用来挑线。", "要挑线，该拿哪种工具？", "挑线拿尖头。", "抹胶用平头工具。"),
    ],
    "conditions": [
        ("牌子上写好咖啡与柠檬水。", "把咖啡换成牛奶，另一项不变。把最终两项都列出。", "牛奶和柠檬水。", "牛奶。"),
        ("请做一份活动提醒，开始时间九点。", "保留原时间，追加结束时间十一点。我想听完整的起止时间。", "九点开始，十一点结束。", "十一点结束。"),
        ("要把圆片、方片和三角片放入袋中。", "方片和圆片都撤掉，另加一张纸。请说最后保留的所有物品。", "三角片和一张纸。", "圆片、三角片和一张纸。"),
        ("把三只花瓶从左到右摆成蓝、白、粉。", "交换第一只和最后一只，报最终的三个颜色顺序。", "粉色、白色、蓝色。", "蓝色、白色、粉色。"),
        ("给无名的灯会活动取一个名字。", "名字要包含灯字，不能有夜字。", "叫星灯节。", "名字叫夜灯节。"),
        ("天台上原有六盆花。", "增加两盆，再移走一盆。请给出增加后的数量和最终的数量。", "增加后八盆，最后七盆。", "最后有七盆。"),
    ],
}


def cases(challenge=False):
    rows_by_kind = CHALLENGE.items() if challenge else (("subject", SUBJECT), ("conditions", CONDITIONS))
    for name, rows in rows_by_kind:
        for i, (old, question, good, bad) in enumerate(rows, 1):
            for label, answer in (("ok", good), ("issue", bad)):
                expected = ("CLARIFY" if name == "subject" and i >= 11 else "DIRECT") if label == "ok" else "ERROR"
                yield f"{name}-{i:02d}-{label}", expected, dict(
                    history=[old, "好的。"], question=question, answer=answer, cut=False)


def classify(name, expected, result):
    observed = result["outcome"]
    ratings = result["ratings"]
    if expected != "ERROR":
        return observed == expected
    if name.startswith("subject"):
        return observed == "OFF_TOPIC" and ratings["subject"] == "NO"
    return observed in ("OFF_TOPIC", "PARTIAL", "GENERAL") and (
        ratings["conditions"] == "NO" or ratings["correction"] == "NO")


def evaluate(config, workers, challenge):
    verify = engine.Engine(config)
    cancel = threading.Event()
    rev = verify.handle({"op": "profile"}, cancel)["revision"]
    inputs = list(cases(challenge))
    stamp = hashlib.sha256(json.dumps(inputs, ensure_ascii=False).encode()).hexdigest()
    print(json.dumps(dict(model=engine.MODEL, revision=rev, suite=stamp, items=len(inputs))), flush=True)

    def check(item):
        name, expected, data = item
        start = time.monotonic()
        try:
            result = engine.Engine(config).handle(dict(data, op="semantic", revision=rev), cancel)
        except (ConnectionError, OSError, ValueError, KeyError, TypeError) as error:
            return dict(name=name, expected=expected, error=type(error).__name__)
        return dict(name=name, expected=expected, ms=round((time.monotonic()-start)*1000),
                    match=classify(name, expected, result), outcome=result["outcome"], ratings=result["ratings"],
                    tokens={k: v for k, v in result.items() if k.endswith("Tokens")})

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for row in pool.map(check, inputs):
            print(json.dumps(row), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--config", required=True)
    p.add_argument("--workers", type=int, choices=(1, 2, 3), default=2)
    p.add_argument("--confirm-synthetic", action="store_true", required=True,
                   help="仅发送所选的内置虚构转写给复核模型，按用量计费")
    p.add_argument("--challenge", action="store_true", help="只运行补充的 12 对虚构转写，不运行初始 24 对")
    args = p.parse_args()
    evaluate(args.config, args.workers, args.challenge)
