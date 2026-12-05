import { PresetProgram } from './types.ts';

export const PRESET_PROGRAMS: readonly PresetProgram[] = [
  // ======================== 1. VISUAL ANIMATIONS ========================
  {
    id: 'alien_dance',
    category: 'animation',
    realtime: true,
    defaultSpeed: 9,
    name: { zh: '外星人跳舞（4帧动画）', en: 'Alien Dance (4-Frame)' },
    description: {
      zh: '4 帧循环像素动画：外星人抬手/迈步跳舞，演示多帧显存块拷贝。',
      en: '4-frame looping pixel animation copying sprite frames from RAM[0..31] to LED VRAM.',
    },
    sourceZh: `; 外星人跳舞：4 帧循环像素动画 (RAM[0..31] -> VRAM[56..63])
.DATA 0,  0x18, 0x3C, 0x7E, 0xDB, 0xFF, 0x24, 0x5A, 0x81
.DATA 8,  0x18, 0xBD, 0xFF, 0xDB, 0xFF, 0x24, 0x5A, 0x42
.DATA 16, 0x30, 0x78, 0xFC, 0xB6, 0xFE, 0x48, 0xB4, 0x02
.DATA 24, 0x0C, 0x1E, 0x3F, 0x6D, 0x7F, 0x12, 0x2D, 0x40
anim_start:
MOV R0, 0           ; 源帧偏移指针 (0..31)
MOV R3, 1           ; 舞步帧号 (1..4)
frame_loop:
MOV R1, 56          ; 显存起始地址 VRAM = 0x38
row_loop:
LOAD R2, [R0]       ; 读取 1 行像素位图
STORE R2, [R1]      ; 写入显存点亮 LED
ADD R0, 1
ADD R1, 1
CMP R1, 64          ; 8 行写完？
JNZ row_loop
OUT R3              ; 输出当前帧号
ADD R3, 1
CMP R0, 32          ; 4 帧全部播完？
JNZ frame_loop
JMP anim_start      ; 无限循环舞步`,
    sourceEn: `; Alien Dance: 4-frame looping sprite animation (RAM[0..31] -> VRAM[56..63])
.DATA 0,  0x18, 0x3C, 0x7E, 0xDB, 0xFF, 0x24, 0x5A, 0x81
.DATA 8,  0x18, 0xBD, 0xFF, 0xDB, 0xFF, 0x24, 0x5A, 0x42
.DATA 16, 0x30, 0x78, 0xFC, 0xB6, 0xFE, 0x48, 0xB4, 0x02
.DATA 24, 0x0C, 0x1E, 0x3F, 0x6D, 0x7F, 0x12, 0x2D, 0x40
anim_start:
MOV R0, 0           ; Source frame byte offset (0..31)
MOV R3, 1           ; Dance frame index (1..4)
frame_loop:
MOV R1, 56          ; LED VRAM start 0x38
row_loop:
LOAD R2, [R0]       ; Load 1 row bitmap byte
STORE R2, [R1]      ; Write to LED VRAM
ADD R0, 1
ADD R1, 1
CMP R1, 64          ; Finished 8 rows?
JNZ row_loop
OUT R3              ; Output frame index
ADD R3, 1
CMP R0, 32          ; Finished 4 frames?
JNZ frame_loop
JMP anim_start      ; Loop dance endlessly`,
    checkpoints: [],
  },
  {
    id: 'beating_heart',
    category: 'animation',
    realtime: true,
    defaultSpeed: 9,
    name: { zh: '跳动爱心（脉冲动画）', en: 'Beating Heart (Pulse)' },
    description: {
      zh: '4 帧脉冲式心形动画，模拟心脏搏动扩张与收缩节律。',
      en: '4-frame pulsing heart animation cycling expansion and contraction in VRAM.',
    },
    sourceZh: `; 跳动爱心：4 帧脉冲循环动画
.DATA 0,  0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00
.DATA 8,  0x00, 0x00, 0x24, 0x7E, 0x7E, 0x3C, 0x18, 0x00
.DATA 16, 0x00, 0x66, 0xFF, 0xFF, 0x7E, 0x3C, 0x18, 0x00
.DATA 24, 0x00, 0x66, 0xDB, 0xE7, 0x7E, 0x3C, 0x18, 0x00
heart_loop:
MOV R0, 0           ; 脉冲帧指针
MOV R3, 1
h_frame:
MOV R1, 56
h_row:
LOAD R2, [R0]       ; 读取爱心行位图
STORE R2, [R1]      ; 写入显存
ADD R0, 1
ADD R1, 1
CMP R1, 64
JNZ h_row
OUT R3              ; 输出心跳脉冲阶段
ADD R3, 1
CMP R0, 32
JNZ h_frame
JMP heart_loop`,
    sourceEn: `; Beating Heart: 4-frame pulsing animation
.DATA 0,  0x00, 0x00, 0x00, 0x18, 0x18, 0x00, 0x00, 0x00
.DATA 8,  0x00, 0x00, 0x24, 0x7E, 0x7E, 0x3C, 0x18, 0x00
.DATA 16, 0x00, 0x66, 0xFF, 0xFF, 0x7E, 0x3C, 0x18, 0x00
.DATA 24, 0x00, 0x66, 0xDB, 0xE7, 0x7E, 0x3C, 0x18, 0x00
heart_loop:
MOV R0, 0           ; Pulse frame pointer
MOV R3, 1
h_frame:
MOV R1, 56
h_row:
LOAD R2, [R0]       ; Load heart row bitmap
STORE R2, [R1]      ; Write to VRAM
ADD R0, 1
ADD R1, 1
CMP R1, 64
JNZ h_row
OUT R3              ; Output pulse phase
ADD R3, 1
CMP R0, 32
JNZ h_frame
JMP heart_loop`,
    checkpoints: [],
  },
  {
    id: 'bouncing_ball',
    category: 'animation',
    realtime: true,
    defaultSpeed: 9,
    name: { zh: '弹球撞墙（物理反弹）', en: 'Bouncing Ball Physics' },
    description: {
      zh: '使用 SHR 位右移计算列掩码，在 8×8 LED 屏幕四壁之间持续反弹并输出撞墙 X 坐标。',
      en: 'Uses SHR bit-shift masks to bounce a pixel continuously across all four 8×8 screen walls.',
    },
    sourceZh: `; 弹球撞墙：8x8 屏幕持续物理反弹 (RAM[0]=dirX, RAM[1]=dirY, RAM[2]=prevVram)
.DATA 0, 0, 0, 57
MOV R0, 2           ; 初始 X = 2
MOV R1, 1           ; 初始 Y = 1
MOV R2, 32          ; 初始像素 128 >> 2 = 32
STORE R2, [57]      ; 点亮起始行 Y=1
ball_loop:
LOAD R2, [0]        ; 读取 X 方向 (0=向右, 1=向左)
CMP R2, 0
JNZ move_left
ADD R0, 1
CMP R0, 7           ; 撞右墙？
JNZ check_y
MOV R2, 1
STORE R2, [0]       ; 反向向左
OUT R0              ; 输出撞墙坐标 7
JMP check_y
move_left:
SUB R0, 1
CMP R0, 0           ; 撞左墙？
JNZ check_y
MOV R2, 0
STORE R2, [0]       ; 反向向右
OUT R0              ; 输出撞墙坐标 0
check_y:
LOAD R2, [1]        ; 读取 Y 方向 (0=向下, 1=向上)
CMP R2, 0
JNZ move_up
ADD R1, 1
CMP R1, 7           ; 撞底墙？
JNZ draw_ball
MOV R2, 1
STORE R2, [1]       ; 反向向上
JMP draw_ball
move_up:
SUB R1, 1
CMP R1, 0           ; 撞顶墙？
JNZ draw_ball
MOV R2, 0
STORE R2, [1]       ; 反向向下
draw_ball:
LOAD R3, [2]        ; 读取上一帧显存行地址
MOV R2, 0
STORE R2, [R3]      ; 擦除旧球位置
MOV R2, 128         ; 0x80 最左列掩码
SHR R2, R0          ; 右移 X 位得到新列掩码
MOV R3, 56
ADD R3, R1          ; 新显存行地址 = 56 + Y
STORE R2, [R3]      ; 点亮新球位置
STORE R3, [2]       ; 记住当前显存地址
JMP ball_loop`,
    sourceEn: `; Bouncing Ball: continuous 8x8 wall bounce (RAM[0]=dirX, RAM[1]=dirY, RAM[2]=prevVram)
.DATA 0, 0, 0, 57
MOV R0, 2           ; Initial X = 2
MOV R1, 1           ; Initial Y = 1
MOV R2, 32          ; Initial bitmask 128 >> 2 = 32
STORE R2, [57]      ; Light initial row Y=1
ball_loop:
LOAD R2, [0]        ; Load X direction (0=right, 1=left)
CMP R2, 0
JNZ move_left
ADD R0, 1
CMP R0, 7           ; Hit right wall?
JNZ check_y
MOV R2, 1
STORE R2, [0]       ; Reverse left
OUT R0              ; Output bounce X=7
JMP check_y
move_left:
SUB R0, 1
CMP R0, 0           ; Hit left wall?
JNZ check_y
MOV R2, 0
STORE R2, [0]       ; Reverse right
OUT R0              ; Output bounce X=0
check_y:
LOAD R2, [1]        ; Load Y direction (0=down, 1=up)
CMP R2, 0
JNZ move_up
ADD R1, 1
CMP R1, 7           ; Hit bottom wall?
JNZ draw_ball
MOV R2, 1
STORE R2, [1]       ; Reverse up
JMP draw_ball
move_up:
SUB R1, 1
CMP R1, 0           ; Hit top wall?
JNZ draw_ball
MOV R2, 0
STORE R2, [1]       ; Reverse down
draw_ball:
LOAD R3, [2]        ; Load previous VRAM row address
MOV R2, 0
STORE R2, [R3]      ; Clear previous ball pixel
MOV R2, 128         ; 0x80 leftmost bitmask
SHR R2, R0          ; Shift right by X for column mask
MOV R3, 56
ADD R3, R1          ; New VRAM address = 56 + Y
STORE R2, [R3]      ; Light new ball pixel
STORE R3, [2]       ; Save current VRAM address
JMP ball_loop`,
    checkpoints: [],
  },
  {
    id: 'cyber_rain',
    category: 'animation',
    realtime: true,
    defaultSpeed: 9,
    name: { zh: '赛博雨滴（位运算特效）', en: 'Cyber Rain (Bitwise FX)' },
    description: {
      zh: '结合 SHL / SHR / XOR / AND 生成伪随机雨点字节，逐行向下滚动矩阵雨幕。',
      en: 'Combines SHL, SHR, XOR, and AND to generate digital raindrops scrolling down LED VRAM.',
    },
    sourceZh: `; 赛博雨滴：SHL / SHR / XOR / AND 位运算矩阵瀑布
.DATA 0, 0xA5, 0x5A
rain_loop:
MOV R0, 62          ; 从倒数第二行向下滚动到第 7 行 (62 -> 63 .. 56 -> 57)
scroll_down:
LOAD R1, [R0]
MOV R2, R0
ADD R2, 1
STORE R1, [R2]      ; 下移一行显存
SUB R0, 1
CMP R0, 55          ; 滚动完 56..62？
JNZ scroll_down
LOAD R0, [0]        ; 读取 LFSR 种子
MOV R1, R0
SHL R1, 1           ; 左移 1 位
MOV R2, R0
SHR R2, 3           ; 右移 3 位
XOR R1, R2          ; 异或混合比特
ADD R1, 29          ; 加素数扰动防止全零
AND R1, 0xFF        ; 截断为 8 位种子
STORE R1, [0]       ; 保存新种子
AND R1, R0          ; 与旧种子按位与形成稀疏雨滴
STORE R1, [56]      ; 写入顶行显存 0x38
JMP rain_loop`,
    sourceEn: `; Cyber Rain: SHL / SHR / XOR / AND bitwise cascade
.DATA 0, 0xA5, 0x5A
rain_loop:
MOV R0, 62          ; Scroll rows 62->63 down to 56->57
scroll_down:
LOAD R1, [R0]
MOV R2, R0
ADD R2, 1
STORE R1, [R2]      ; Shift row down by 1
SUB R0, 1
CMP R0, 55          ; Scrolled rows 56..62?
JNZ scroll_down
LOAD R0, [0]        ; Load LFSR seed
MOV R1, R0
SHL R1, 1           ; Shift left 1
MOV R2, R0
SHR R2, 3           ; Shift right 3
XOR R1, R2          ; XOR bit mixing
ADD R1, 29          ; Prime offset avoids zero lock
AND R1, 0xFF        ; Mask to 8-bit byte
STORE R1, [0]       ; Save new seed
AND R1, R0          ; Sparse raindrop mask via AND
STORE R1, [56]      ; Write top VRAM row 0x38
JMP rain_loop`,
    checkpoints: [],
  },
  {
    id: 'led_pixel_art',
    category: 'animation',
    realtime: false,
    defaultSpeed: 8,
    name: { zh: '8×8 LED 像素画演示', en: '8×8 LED Pixel Art' },
    description: {
      zh: '依次拷贝 3 帧图案至显存 RAM[56..63] 后停机，适合单步观察显存写入。',
      en: 'Copies 3 frames into VRAM[56..63] and halts cleanly for step-by-step inspection.',
    },
    sourceZh: `; 8x8 LED 像素动画：将 3 帧图案从 RAM[0..23] 刷入显存 RAM[56..63]
.DATA 0,  0x00, 0x00, 0x18, 0x3C, 0x3C, 0x18, 0x00, 0x00
.DATA 8,  0x00, 0x66, 0xFF, 0xFF, 0x7E, 0x3C, 0x18, 0x00
.DATA 16, 0x18, 0x3C, 0x7E, 0xDB, 0xFF, 0x24, 0x5A, 0xA5
MOV R0, 0           ; 源帧偏移指针 (0 -> 8 -> 16 -> 24)
MOV R3, 1           ; 帧序号 (1..3)
frame_loop:
MOV R1, 56          ; 显存目标指针 VRAM = 0x38 (56..63)
row_loop:
LOAD R2, [R0]       ; 读取当前帧的一行像素字节
STORE R2, [R1]      ; 写入显存点亮 LED 行
ADD R0, 1           ; 源地址 +1
ADD R1, 1           ; 显存地址 +1
CMP R1, 64          ; 8 行是否刷完？
JNZ row_loop        ; 未完继续下一行
OUT R3              ; 输出已渲染帧号
ADD R3, 1           ; 帧序号 +1
CMP R0, 24          ; 3 帧是否全部播完？
JNZ frame_loop      ; 未完切下一帧
HALT                ; 停机`,
    sourceEn: `; 8x8 LED animation: copy 3 frames from RAM[0..23] to VRAM[56..63]
.DATA 0,  0x00, 0x00, 0x18, 0x3C, 0x3C, 0x18, 0x00, 0x00
.DATA 8,  0x00, 0x66, 0xFF, 0xFF, 0x7E, 0x3C, 0x18, 0x00
.DATA 16, 0x18, 0x3C, 0x7E, 0xDB, 0xFF, 0x24, 0x5A, 0xA5
MOV R0, 0           ; Source frame offset pointer (0..23)
MOV R3, 1           ; Frame index (1..3)
frame_loop:
MOV R1, 56          ; Target VRAM pointer = 0x38 (56..63)
row_loop:
LOAD R2, [R0]       ; Load 1 byte row bitmap from RAM[R0]
STORE R2, [R1]      ; Write row byte into LED VRAM
ADD R0, 1           ; Advance source pointer
ADD R1, 1           ; Advance VRAM pointer
CMP R1, 64          ; Finished all 8 LED rows?
JNZ row_loop        ; Continue row copy if not 64
OUT R3              ; Output rendered frame number
ADD R3, 1           ; Increment frame number
CMP R0, 24          ; Finished all 3 frames?
JNZ frame_loop      ; Render next frame if not 24
HALT                ; Halt CPU`,
    checkpoints: [
      {
        id: 'led-load-10',
        line: 10,
        visitNumber: 10,
        target: { kind: 'REG', reg: 'R2' },
        prompt: {
          zh: '即将执行 LOAD R2, [R0] 读取第 2 帧第 2 行（0x66），十进制值是多少？',
          en: 'Executing LOAD R2, [R0] for frame 2 row 1 (0x66). What decimal value enters R2?',
        },
        explanation: {
          zh: '十六进制 0x66 = 6×16 + 6 = 102（二进制 01100110，点亮心形顶部的两对对称像素）。',
          en: 'Hex 0x66 equals decimal 102 (0b01100110), lighting two symmetric pixel pairs.',
        },
      },
      {
        id: 'led-out-2',
        line: 16,
        visitNumber: 2,
        target: { kind: 'OUT' },
        prompt: {
          zh: '第二帧 8 行显存全部刷新完毕，即将执行 OUT R3，将输出第几帧？',
          en: 'All 8 VRAM rows written for frame 2; what value will OUT R3 print?',
        },
        explanation: {
          zh: 'R3 记录当前渲染的帧号，第 2 帧完成时 R3 = 2。',
          en: 'R3 tracks the rendered frame counter, so OUT R3 outputs 2.',
        },
      },
    ],
  },

  // ======================== 2. PLAYABLE GAMES ========================
  {
    id: 'pixel_chomp',
    category: 'game',
    realtime: true,
    defaultSpeed: 10,
    name: { zh: '【可操控游戏】像素吃豆探险', en: '[Game] Pixel Chomp Quest' },
    description: {
      zh: '用虚拟手柄或 WASD/方向键控制光点吃掉目标豆，吃到后刷新目标并在控制台输出得分！',
      en: 'Control the LED pixel via virtual D-pad or WASD/Arrows to eat target coins and score!',
    },
    sourceZh: `; 像素吃豆探险：RAM[0..1]=玩家(px,py), RAM[2..3]=目标(tx,ty), RAM[4]=得分, RAM[55]=手柄端口
.DATA 0, 1, 3, 5, 4, 0
JMP render_game     ; 首帧立即渲染
chomp_loop:
LOAD R0, [55]       ; 轮询硬件手柄端口 0x37 (1上 2下 3左 4右)
CMP R0, 0
JZ chomp_loop       ; 无输入时保持画面无闪烁等待
MOV R1, 0
STORE R1, [55]      ; 应答清零输入端口
CMP R0, 1           ; 上移？
JNZ chk_down
LOAD R1, [1]
CMP R1, 0
JZ check_eat
SUB R1, 1
STORE R1, [1]
JMP check_eat
chk_down:
CMP R0, 2           ; 下移？
JNZ chk_left
LOAD R1, [1]
CMP R1, 7
JZ check_eat
ADD R1, 1
STORE R1, [1]
JMP check_eat
chk_left:
CMP R0, 3           ; 左移？
JNZ chk_right
LOAD R1, [0]
CMP R1, 0
JZ check_eat
SUB R1, 1
STORE R1, [0]
JMP check_eat
chk_right:
CMP R0, 4           ; 右移？
JNZ check_eat
LOAD R1, [0]
CMP R1, 7
JZ check_eat
ADD R1, 1
STORE R1, [0]
check_eat:
LOAD R0, [0]        ; 检查 px == tx
LOAD R1, [2]
CMP R0, R1
JNZ render_game
LOAD R0, [1]        ; 检查 py == ty
LOAD R1, [3]
CMP R0, R1
JNZ render_game
LOAD R2, [4]        ; 吃到豆子！得分 +1
ADD R2, 1
STORE R2, [4]
OUT R2              ; 控制台输出最新得分
LOAD R0, [2]        ; 伪随机生成下一个目标 X
MUL R0, 5
ADD R0, R2
ADD R0, 3
AND R0, 7
LOAD R1, [3]        ; 伪随机生成下一个目标 Y
MUL R1, 3
ADD R1, R2
ADD R1, 5
AND R1, 7
LOAD R3, [0]
CMP R0, R3          ; 避免刷在玩家当前 X
JNZ save_coin
ADD R0, 1
AND R0, 7
save_coin:
STORE R0, [2]
STORE R1, [3]
render_game:
MOV R3, 0           ; 清空 8 行显存并立即重绘
STORE R3, [56]
STORE R3, [57]
STORE R3, [58]
STORE R3, [59]
STORE R3, [60]
STORE R3, [61]
STORE R3, [62]
STORE R3, [63]
LOAD R0, [2]        ; 绘制目标豆子
LOAD R1, [3]
MOV R2, 128
SHR R2, R0
ADD R1, 56
STORE R2, [R1]
LOAD R0, [0]        ; 按位 OR 叠加绘制玩家光点
LOAD R1, [1]
ADD R1, 56
LOAD R3, [R1]
MOV R2, 128
SHR R2, R0
OR R3, R2
STORE R3, [R1]
JMP chomp_loop`,
    sourceEn: `; Pixel Chomp Quest: RAM[0..1]=player(x,y), RAM[2..3]=coin(x,y), RAM[4]=score, RAM[55]=gamepad
.DATA 0, 1, 3, 5, 4, 0
JMP render_game     ; Render initial frame immediately
chomp_loop:
LOAD R0, [55]       ; Poll hardware gamepad port 0x37 (1U 2D 3L 4R)
CMP R0, 0
JZ chomp_loop       ; Keep steady LED display while idle
MOV R1, 0
STORE R1, [55]      ; Acknowledge & clear input port
CMP R0, 1           ; Move Up?
JNZ chk_down
LOAD R1, [1]
CMP R1, 0
JZ check_eat
SUB R1, 1
STORE R1, [1]
JMP check_eat
chk_down:
CMP R0, 2           ; Move Down?
JNZ chk_left
LOAD R1, [1]
CMP R1, 7
JZ check_eat
ADD R1, 1
STORE R1, [1]
JMP check_eat
chk_left:
CMP R0, 3           ; Move Left?
JNZ chk_right
LOAD R1, [0]
CMP R1, 0
JZ check_eat
SUB R1, 1
STORE R1, [0]
JMP check_eat
chk_right:
CMP R0, 4           ; Move Right?
JNZ check_eat
LOAD R1, [0]
CMP R1, 7
JZ check_eat
ADD R1, 1
STORE R1, [0]
check_eat:
LOAD R0, [0]        ; Check px == tx
LOAD R1, [2]
CMP R0, R1
JNZ render_game
LOAD R0, [1]        ; Check py == ty
LOAD R1, [3]
CMP R0, R1
JNZ render_game
LOAD R2, [4]        ; Coin eaten! Increment score
ADD R2, 1
STORE R2, [4]
OUT R2              ; Output new score to console
LOAD R0, [2]        ; Compute next target X
MUL R0, 5
ADD R0, R2
ADD R0, 3
AND R0, 7
LOAD R1, [3]        ; Compute next target Y
MUL R1, 3
ADD R1, R2
ADD R1, 5
AND R1, 7
LOAD R3, [0]
CMP R0, R3          ; Avoid spawning directly on player X
JNZ save_coin
ADD R0, 1
AND R0, 7
save_coin:
STORE R0, [2]
STORE R1, [3]
render_game:
MOV R3, 0           ; Clear 8 VRAM rows & composite frame
STORE R3, [56]
STORE R3, [57]
STORE R3, [58]
STORE R3, [59]
STORE R3, [60]
STORE R3, [61]
STORE R3, [62]
STORE R3, [63]
LOAD R0, [2]        ; Draw target coin
LOAD R1, [3]
MOV R2, 128
SHR R2, R0
ADD R1, 56
STORE R2, [R1]
LOAD R0, [0]        ; Composite player pixel via bitwise OR
LOAD R1, [1]
ADD R1, 56
LOAD R3, [R1]
MOV R2, 128
SHR R2, R0
OR R3, R2
STORE R3, [R1]
JMP chomp_loop`,
    checkpoints: [],
  },
  {
    id: 'gamepad_paint',
    category: 'game',
    realtime: true,
    defaultSpeed: 10,
    name: { zh: '【可操控工具】手柄像素涂鸦', en: '[Tool] Gamepad Pixel Paint' },
    description: {
      zh: '用方向键移动闪烁光标，按动作键（ACT / 空格）用 XOR 翻转点亮或熄灭当前像素格！',
      en: 'Move the blinking cursor with D-pad/WASD and press ACT/Space to toggle pixels via XOR!',
    },
    sourceZh: `; 手柄像素涂鸦：RAM[0..1]=光标(cx,cy), RAM[2]=闪烁相, RAM[16..23]=画布, RAM[55]=手柄
.DATA 0, 3, 3, 0
paint_loop:
LOAD R0, [55]       ; 读取手柄端口 0x37
CMP R0, 0
JZ draw_canvas
MOV R1, 0
STORE R1, [55]      ; 清空输入端口
CMP R0, 1           ; 上
JNZ p_down
LOAD R1, [1]
CMP R1, 0
JZ draw_canvas
SUB R1, 1
STORE R1, [1]
JMP draw_canvas
p_down:
CMP R0, 2           ; 下
JNZ p_left
LOAD R1, [1]
CMP R1, 7
JZ draw_canvas
ADD R1, 1
STORE R1, [1]
JMP draw_canvas
p_left:
CMP R0, 3           ; 左
JNZ p_right
LOAD R1, [0]
CMP R1, 0
JZ draw_canvas
SUB R1, 1
STORE R1, [0]
JMP draw_canvas
p_right:
CMP R0, 4           ; 右
JNZ p_act
LOAD R1, [0]
CMP R1, 7
JZ draw_canvas
ADD R1, 1
STORE R1, [0]
JMP draw_canvas
p_act:
CMP R0, 5           ; 动作键 ACT：用 XOR 翻转当前画布像素
JNZ draw_canvas
LOAD R1, [1]
ADD R1, 16          ; 定位画布行 RAM[16 + cy]
LOAD R2, [R1]
LOAD R0, [0]
MOV R3, 128
SHR R3, R0
XOR R2, R3          ; 翻转像素位
STORE R2, [R1]
OUT R2              ; 输出修改后的行字节
draw_canvas:
MOV R0, 16          ; 将持久化画布 RAM[16..23] 刷新到 VRAM[56..63]
MOV R1, 56
copy_c:
LOAD R2, [R0]
STORE R2, [R1]
ADD R0, 1
ADD R1, 1
CMP R1, 64
JNZ copy_c
LOAD R2, [2]        ; 翻转闪烁标志
XOR R2, 1
STORE R2, [2]
CMP R2, 0
JZ paint_loop
LOAD R0, [0]        ; 闪烁态：用 XOR 叠加显示光标
LOAD R1, [1]
ADD R1, 56
LOAD R2, [R1]
MOV R3, 128
SHR R3, R0
XOR R2, R3
STORE R2, [R1]
JMP paint_loop`,
    sourceEn: `; Gamepad Pixel Paint: RAM[0..1]=cursor, RAM[2]=blink, RAM[16..23]=canvas, RAM[55]=gamepad
.DATA 0, 3, 3, 0
paint_loop:
LOAD R0, [55]       ; Read gamepad port 0x37
CMP R0, 0
JZ draw_canvas
MOV R1, 0
STORE R1, [55]      ; Clear input port
CMP R0, 1           ; Up
JNZ p_down
LOAD R1, [1]
CMP R1, 0
JZ draw_canvas
SUB R1, 1
STORE R1, [1]
JMP draw_canvas
p_down:
CMP R0, 2           ; Down
JNZ p_left
LOAD R1, [1]
CMP R1, 7
JZ draw_canvas
ADD R1, 1
STORE R1, [1]
JMP draw_canvas
p_left:
CMP R0, 3           ; Left
JNZ p_right
LOAD R1, [0]
CMP R1, 0
JZ draw_canvas
SUB R1, 1
STORE R1, [0]
JMP draw_canvas
p_right:
CMP R0, 4           ; Right
JNZ p_act
LOAD R1, [0]
CMP R1, 7
JZ draw_canvas
ADD R1, 1
STORE R1, [0]
JMP draw_canvas
p_act:
CMP R0, 5           ; ACT button: toggle canvas pixel via XOR
JNZ draw_canvas
LOAD R1, [1]
ADD R1, 16          ; Canvas row RAM[16 + cy]
LOAD R2, [R1]
LOAD R0, [0]
MOV R3, 128
SHR R3, R0
XOR R2, R3          ; Toggle pixel bit
STORE R2, [R1]
OUT R2              ; Output updated row byte
draw_canvas:
MOV R0, 16          ; Copy persistent canvas RAM[16..23] -> VRAM[56..63]
MOV R1, 56
copy_c:
LOAD R2, [R0]
STORE R2, [R1]
ADD R0, 1
ADD R1, 1
CMP R1, 64
JNZ copy_c
LOAD R2, [2]        ; Toggle cursor blink flag
XOR R2, 1
STORE R2, [2]
CMP R2, 0
JZ paint_loop
LOAD R0, [0]        ; Blink on: overlay cursor via XOR
LOAD R1, [1]
ADD R1, 56
LOAD R2, [R1]
MOV R3, 128
SHR R3, R0
XOR R2, R3
STORE R2, [R1]
JMP paint_loop`,
    checkpoints: [],
  },

  // ======================== 3. CLASSIC ALGORITHMS ========================
  {
    id: 'sum_1_to_10',
    category: 'algorithm',
    realtime: false,
    defaultSpeed: 3,
    name: { zh: '1 到 10 累加求和', en: 'Sum 1 to 10' },
    description: {
      zh: '使用 R0 计数器与 R1 累加器循环求和，演示 ADD / SUB / JNZ / OUT。',
      en: 'Loops R0 from 10 down to 1 accumulating into R1 via ADD, SUB, JNZ, and OUT.',
    },
    sourceZh: `; 1 到 10 累加求和 (结果输出 55)
MOV R0, 10          ; 循环计数器 R0 = 10
MOV R1, 0           ; 累加和寄存器 R1 = 0
loop:
ADD R1, R0          ; R1 = R1 + R0
SUB R0, 1           ; R0 = R0 - 1 (影响 ZF 零标志)
JNZ loop            ; 若 R0 != 0 跳回 loop
OUT R1              ; 输出最终累加和 55
HALT                ; 停机`,
    sourceEn: `; Sum 1 to 10 (outputs 55)
MOV R0, 10          ; Loop counter R0 = 10
MOV R1, 0           ; Accumulator R1 = 0
loop:
ADD R1, R0          ; R1 = R1 + R0
SUB R0, 1           ; R0 = R0 - 1 (updates ZF)
JNZ loop            ; Jump back if R0 != 0
OUT R1              ; Output final sum 55
HALT                ; Halt CPU`,
    checkpoints: [
      {
        id: 'sum-add-2',
        line: 5,
        visitNumber: 2,
        target: { kind: 'REG', reg: 'R1' },
        prompt: {
          zh: '即将执行 ADD R1, R0（当前累加中），执行后 R1 的值是多少？',
          en: 'About to execute ADD R1, R0. What will R1 hold afterward?',
        },
        explanation: {
          zh: 'ADD R1, R0 将 R1 与 R0 相加后存回 R1（10 + 9 = 19），并同步刷新 ZF/NF/OF。',
          en: 'ADD R1, R0 adds R0 into R1 (10 + 9 = 19) and updates ZF/NF/OF flags.',
        },
      },
      {
        id: 'sum-out-1',
        line: 8,
        visitNumber: 1,
        target: { kind: 'OUT' },
        prompt: {
          zh: '循环结束，即将执行 OUT R1，控制台将输出什么数值？',
          en: 'Loop finished; about to execute OUT R1. What value will be output?',
        },
        explanation: {
          zh: '10 + 9 + ... + 1 累加完成后 R1 = 55，OUT R1 将 55 写入文本输出缓冲区。',
          en: 'After summing 10 down to 1, R1 equals 55, which OUT R1 prints to output.',
        },
      },
    ],
  },
  {
    id: 'fibonacci',
    category: 'algorithm',
    realtime: false,
    defaultSpeed: 3,
    name: { zh: '斐波那契数列生成', en: 'Fibonacci Sequence' },
    description: {
      zh: '生成前 10 项斐波那契数输出至控制台，并依次写入内存 RAM[0..9]。',
      en: 'Generates the first 10 Fibonacci numbers to console output and RAM[0..9].',
    },
    sourceZh: `; 生成前 10 项斐波那契数列并存入 RAM[0..9]
MOV R0, 1           ; 当前项 a = 1
MOV R1, 1           ; 下一项 b = 1
MOV R2, 0           ; 索引与 RAM 写入指针 (0..9)
fib_loop:
OUT R0              ; 输出当前斐波那契数
STORE R0, [R2]      ; 写入 RAM[R2]
MOV R3, R0          ; R3 = a
ADD R3, R1          ; R3 = a + b
MOV R0, R1          ; a = b
MOV R1, R3          ; b = R3
ADD R2, 1           ; 索引加 1
CMP R2, 10          ; 是否生成满 10 项？
JNZ fib_loop        ; 未满则继续循环
HALT                ; 停机`,
    sourceEn: `; Generate first 10 Fibonacci numbers into RAM[0..9]
MOV R0, 1           ; Current term a = 1
MOV R1, 1           ; Next term b = 1
MOV R2, 0           ; Index & RAM write pointer (0..9)
fib_loop:
OUT R0              ; Output current Fibonacci term
STORE R0, [R2]      ; Write R0 to RAM[R2]
MOV R3, R0          ; R3 = a
ADD R3, R1          ; R3 = a + b
MOV R0, R1          ; a = b
MOV R1, R3          ; b = R3
ADD R2, 1           ; Increment index
CMP R2, 10          ; Generated 10 terms?
JNZ fib_loop        ; Continue loop if not 10
HALT                ; Halt CPU`,
    checkpoints: [
      {
        id: 'fib-add-4',
        line: 9,
        visitNumber: 4,
        target: { kind: 'REG', reg: 'R3' },
        prompt: {
          zh: '正在计算下一项 ADD R3, R1，执行后临时寄存器 R3 的值是多少？',
          en: 'Computing next term with ADD R3, R1. What will R3 hold afterward?',
        },
        explanation: {
          zh: '第 4 轮迭代中 R3=3, R1=5，执行 ADD R3, R1 得到下一项 8。',
          en: 'On iteration 4, R3=3 and R1=5; ADD R3, R1 computes the next term 8.',
        },
      },
      {
        id: 'fib-out-6',
        line: 6,
        visitNumber: 6,
        target: { kind: 'OUT' },
        prompt: {
          zh: '即将执行第 6 次 OUT R0，本次将输出哪一个斐波那契数？',
          en: 'About to execute the 6th OUT R0. Which Fibonacci value will print?',
        },
        explanation: {
          zh: '前 6 项依次为 1, 1, 2, 3, 5, 8，第 6 次输出为 8。',
          en: 'The first six terms are 1, 1, 2, 3, 5, 8, so the 6th output is 8.',
        },
      },
    ],
  },
  {
    id: 'array_max',
    category: 'algorithm',
    realtime: false,
    defaultSpeed: 3,
    name: { zh: '内存数组找最大值', en: 'Max in Memory Array' },
    description: {
      zh: '预置 8 字节数组于 RAM[32..39]，利用指针遍历比较并输出最大值 215。',
      en: 'Scans 8 bytes preloaded at RAM[32..39] via indirect addressing and outputs max 215.',
    },
    sourceZh: `; 扫描内存数组 RAM[32..39] 寻找最大值 (结果 215)
.DATA 32, 24, 91, 47, 215, 68, 133, 19, 104
MOV R0, 32          ; 指针 R0 = 数组起始地址 0x20
LOAD R1, [R0]       ; R1 记录当前最大值 (初值 24)
scan:
ADD R0, 1           ; 指针前移 1 字节
CMP R0, 40          ; 到达数组末尾 0x28？
JZ done             ; 扫描完成则跳至 done
LOAD R2, [R0]       ; R2 = 当前读取的数组元素
CMP R2, R1          ; 比较 R2 - R1 (负数置位 NF=1)
JN scan             ; 若 R2 < R1 则保持原最大值
MOV R1, R2          ; 刷新最大值为 R2
JMP scan            ; 继续扫描下一项
done:
STORE R1, [40]      ; 将最大值写入 RAM[40]
OUT R1              ; 输出最大值 215
HALT                ; 停机`,
    sourceEn: `; Scan memory array RAM[32..39] for maximum value (215)
.DATA 32, 24, 91, 47, 215, 68, 133, 19, 104
MOV R0, 32          ; Pointer R0 = array base 0x20
LOAD R1, [R0]       ; R1 holds current max (initial 24)
scan:
ADD R0, 1           ; Advance pointer by 1 byte
CMP R0, 40          ; Reached end address 0x28?
JZ done             ; Exit loop if done
LOAD R2, [R0]       ; R2 = current array element
CMP R2, R1          ; Compute R2 - R1 (sets NF=1 if smaller)
JN scan             ; Skip update if R2 < R1
MOV R1, R2          ; Update max R1 = R2
JMP scan            ; Continue scanning
done:
STORE R1, [40]      ; Store max into RAM[40]
OUT R1              ; Output max value 215
HALT                ; Halt CPU`,
    checkpoints: [
      {
        id: 'max-mov-2',
        line: 12,
        visitNumber: 2,
        target: { kind: 'REG', reg: 'R1' },
        prompt: {
          zh: '发现更大元素！即将执行 MOV R1, R2，更新后最大值 R1 为多少？',
          en: 'Larger element found! Executing MOV R1, R2. What is the new max R1?',
        },
        explanation: {
          zh: 'CMP R2, R1 结果为正（NF=0），未触发 JN 跳过，故将 R2=215 写入 R1。',
          en: 'CMP R2, R1 was positive (NF=0), so JN was not taken and R1 updates to 215.',
        },
      },
      {
        id: 'max-out-1',
        line: 16,
        visitNumber: 1,
        target: { kind: 'OUT' },
        prompt: {
          zh: '数组扫描结束，执行 OUT R1 后输出的最大值是多少？',
          en: 'Array scan complete; what maximum value will OUT R1 print?',
        },
        explanation: {
          zh: '数组 [24, 91, 47, 215, 68, 133, 19, 104] 中的最大值为 215。',
          en: 'Among [24, 91, 47, 215, 68, 133, 19, 104], the maximum is 215.',
        },
      },
    ],
  },
  {
    id: 'countdown_branch',
    category: 'algorithm',
    realtime: false,
    defaultSpeed: 3,
    name: { zh: '倒计时与条件跳转演示', en: 'Countdown & Branching' },
    description: {
      zh: '演示 5→0 倒计时、负数标志 NF 触发 JN 跳转及 16 位有符号整数溢出 OF=1。',
      en: 'Demonstrates 5→0 countdown, negative flag JN branch, and 16-bit signed overflow (OF=1).',
    },
    sourceZh: `; 倒计时与条件跳转演示 (测试 JZ / JNZ / JN 与溢出标志 OF)
MOV R0, 5           ; 倒计时初值 R0 = 5
tick:
OUT R0              ; 输出当前倒计时数值
SUB R0, 1           ; R0 = R0 - 1
JNZ tick            ; 非零则继续倒数
OUT R0              ; 输出零点 0
SUB R0, 1           ; 再减 1 得 -1 (置位 NF=1)
JN neg_branch       ; NF=1 跳转至负数处理分支
JMP finish
neg_branch:
OUT R0              ; 输出 -1
MOV R1, 32767       ; 装载有符号 16 位最大正整数
ADD R1, 1           ; 32767 + 1 触发有符号溢出 (OF=1, R1=-32768)
finish:
HALT                ; 停机`,
    sourceEn: `; Countdown & conditional branching (tests JNZ / JN / OF=1)
MOV R0, 5           ; Initial countdown R0 = 5
tick:
OUT R0              ; Output current countdown value
SUB R0, 1           ; R0 = R0 - 1
JNZ tick            ; Loop while R0 != 0
OUT R0              ; Output zero
SUB R0, 1           ; Decrement below zero to -1 (sets NF=1)
JN neg_branch       ; Branch to negative handler when NF=1
JMP finish
neg_branch:
OUT R0              ; Output -1
MOV R1, 32767       ; Max signed 16-bit integer
ADD R1, 1           ; 32767 + 1 wraps to -32768 (sets OF=1)
finish:
HALT                ; Halt CPU`,
    checkpoints: [
      {
        id: 'cd-sub-neg',
        line: 8,
        visitNumber: 1,
        target: { kind: 'REG', reg: 'R0' },
        prompt: {
          zh: '当前 R0 = 0，即将执行 SUB R0, 1，执行后 R0 的值是多少？',
          en: 'Currently R0 = 0. Executing SUB R0, 1—what will R0 become?',
        },
        explanation: {
          zh: '0 - 1 = -1，结果小于零会置位负标志 NF=1，使随后的 JN neg_branch 跳转成立。',
          en: '0 - 1 = -1 sets NF=1 (Negative Flag), causing the following JN branch to be taken.',
        },
      },
      {
        id: 'cd-add-of',
        line: 14,
        visitNumber: 1,
        target: { kind: 'REG', reg: 'R1' },
        prompt: {
          zh: 'R1 为 16 位最大正整数 32767，执行 ADD R1, 1 后补码回绕值是多少？',
          en: 'R1 is max int16 (32767). What 16-bit wrapped value results from ADD R1, 1?',
        },
        explanation: {
          zh: '有符号 16 位整数范围为 [-32768, 32767]，32767 + 1 发生上溢回绕为 -32768，同时置位 OF=1 与 NF=1。',
          en: 'Signed 16-bit wraps 32767 + 1 to -32768 and raises Overflow (OF=1) & Negative (NF=1).',
        },
      },
    ],
  },
];

export function getPresetById(id: string): PresetProgram {
  return PRESET_PROGRAMS.find((p) => p.id === id) ?? PRESET_PROGRAMS[0];
}
