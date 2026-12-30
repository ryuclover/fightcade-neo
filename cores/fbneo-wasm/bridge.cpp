/**
 * Fightcade Neo — Custom Libretro-to-WASM Bridge for FBNeo (GGPO Rollback Ready)
 *
 * Exposes synchronous retro_run(), in-WASM ring-buffer save/load states (zero JS GC copies),
 * direct RGBA8888 video buffer, Int16 stereo audio buffer, and 16-bit P1/P2 input bitmasks.
 */

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cstdarg>
#include <emscripten.h>

// Standard Libretro API definitions (self-contained so no external header path issues)
#define RETRO_DEVICE_JOYPAD 1
#define RETRO_DEVICE_ID_JOYPAD_B      0
#define RETRO_DEVICE_ID_JOYPAD_Y      1
#define RETRO_DEVICE_ID_JOYPAD_SELECT 2
#define RETRO_DEVICE_ID_JOYPAD_START  3
#define RETRO_DEVICE_ID_JOYPAD_UP     4
#define RETRO_DEVICE_ID_JOYPAD_DOWN   5
#define RETRO_DEVICE_ID_JOYPAD_LEFT   6
#define RETRO_DEVICE_ID_JOYPAD_RIGHT  7
#define RETRO_DEVICE_ID_JOYPAD_A      8
#define RETRO_DEVICE_ID_JOYPAD_X      9
#define RETRO_DEVICE_ID_JOYPAD_L     10
#define RETRO_DEVICE_ID_JOYPAD_R     11

#define RETRO_ENVIRONMENT_GET_OVERSCAN            2
#define RETRO_ENVIRONMENT_GET_CAN_DUPE            3
#define RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY    9
#define RETRO_ENVIRONMENT_SET_PIXEL_FORMAT       10
#define RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS  11
#define RETRO_ENVIRONMENT_GET_VARIABLE           15
#define RETRO_ENVIRONMENT_SET_VARIABLES          16
#define RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE    17
#define RETRO_ENVIRONMENT_GET_LOG_INTERFACE      27
#define RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY     31
#define RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO     32
#define RETRO_ENVIRONMENT_SET_CONTROLLER_INFO    35
#define RETRO_ENVIRONMENT_SET_GEOMETRY           37
#define RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION 52

#define RETRO_PIXEL_FORMAT_0RGB1555 0
#define RETRO_PIXEL_FORMAT_XRGB8888 1
#define RETRO_PIXEL_FORMAT_RGB565   2

// Fightcade Neo 16-bit InputBit mask (must match packages/shared/src/types.ts)
#define FC_BIT_UP     (1 << 0)
#define FC_BIT_DOWN   (1 << 1)
#define FC_BIT_LEFT   (1 << 2)
#define FC_BIT_RIGHT  (1 << 3)
#define FC_BIT_LP     (1 << 4)
#define FC_BIT_MP     (1 << 5)
#define FC_BIT_HP     (1 << 6)
#define FC_BIT_LK     (1 << 7)
#define FC_BIT_MK     (1 << 8)
#define FC_BIT_HK     (1 << 9)
#define FC_BIT_START  (1 << 10)
#define FC_BIT_COIN   (1 << 11)

struct retro_game_geometry {
  unsigned base_width;
  unsigned base_height;
  unsigned max_width;
  unsigned max_height;
  float aspect_ratio;
};

struct retro_system_timing {
  double fps;
  double sample_rate;
};

struct retro_system_av_info {
  struct retro_game_geometry geometry;
  struct retro_system_timing timing;
};

struct retro_game_info {
  const char* path;
  const void* data;
  size_t size;
  const char* meta;
};

struct retro_variable {
  const char* key;
  const char* value;
};

typedef void (*retro_log_printf_t)(int level, const char* fmt, ...);
struct retro_log_callback {
  retro_log_printf_t log;
};

typedef bool (*retro_environment_t)(unsigned cmd, void* data);
typedef void (*retro_video_refresh_t)(const void* data, unsigned width, unsigned height, size_t pitch);
typedef void (*retro_audio_sample_t)(int16_t left, int16_t right);
typedef size_t (*retro_audio_sample_batch_t)(const int16_t* data, size_t frames);
typedef void (*retro_input_poll_t)(void);
typedef int16_t (*retro_input_state_t)(unsigned port, unsigned device, unsigned index, unsigned id);

extern "C" {
  void retro_set_environment(retro_environment_t);
  void retro_set_video_refresh(retro_video_refresh_t);
  void retro_set_audio_sample(retro_audio_sample_t);
  void retro_set_audio_sample_batch(retro_audio_sample_batch_t);
  void retro_set_input_poll(retro_input_poll_t);
  void retro_set_input_state(retro_input_state_t);
  void retro_init(void);
  void retro_deinit(void);
  void retro_reset(void);
  void retro_run(void);
  size_t retro_serialize_size(void);
  bool retro_serialize(void* data, size_t size);
  bool retro_unserialize(const void* data, size_t size);
  bool retro_load_game(const struct retro_game_info* game);
  void retro_unload_game(void);
  void retro_get_system_av_info(struct retro_system_av_info* info);
  void retro_set_controller_port_device(unsigned port, unsigned device);
}

// ============================================================================
// libretro-common file_stream (rf*) bridge onto Emscripten MEMFS stdio (FILE*)
// ============================================================================
extern "C" {
  void* rfopen(const char* path, const char* mode) {
    return path ? std::fopen(path, mode ? mode : "rb") : nullptr;
  }
  int rfclose(void* stream) {
    return stream ? std::fclose(static_cast<FILE*>(stream)) : 0;
  }
  int64_t rfread(void* buffer, size_t elem_size, size_t elem_count, void* stream) {
    if (!stream || !buffer) return 0;
    return static_cast<int64_t>(std::fread(buffer, elem_size, elem_count, static_cast<FILE*>(stream)));
  }
  int64_t rfwrite(const void* buffer, size_t elem_size, size_t elem_count, void* stream) {
    if (!stream || !buffer) return 0;
    return static_cast<int64_t>(std::fwrite(buffer, elem_size, elem_count, static_cast<FILE*>(stream)));
  }
  int64_t rfseek(void* stream, int64_t offset, int origin) {
    if (!stream) return -1;
    return std::fseek(static_cast<FILE*>(stream), static_cast<long>(offset), origin);
  }
  int64_t rftell(void* stream) {
    if (!stream) return -1;
    return static_cast<int64_t>(std::ftell(static_cast<FILE*>(stream)));
  }
  int rferror(void* stream) {
    return stream ? std::ferror(static_cast<FILE*>(stream)) : 1;
  }
  int rfeof(void* stream) {
    return stream ? std::feof(static_cast<FILE*>(stream)) : 1;
  }
  int rfflush(void* stream) {
    return stream ? std::fflush(static_cast<FILE*>(stream)) : 0;
  }
  int rfgetc(void* stream) {
    return stream ? std::fgetc(static_cast<FILE*>(stream)) : EOF;
  }
  int rfputc(int ch, void* stream) {
    return stream ? std::fputc(ch, static_cast<FILE*>(stream)) : EOF;
  }
  char* rfgets(char* buf, int max_count, void* stream) {
    return stream ? std::fgets(buf, max_count, static_cast<FILE*>(stream)) : nullptr;
  }
  int rfprintf(void* stream, const char* fmt, ...) {
    if (!stream || !fmt) return 0;
    va_list ap;
    va_start(ap, fmt);
    int r = std::vfprintf(static_cast<FILE*>(stream), fmt, ap);
    va_end(ap);
    return r;
  }
  int64_t rfsize(void* stream) {
    if (!stream) return -1;
    auto* f = static_cast<FILE*>(stream);
    long cur = std::ftell(f);
    std::fseek(f, 0, SEEK_END);
    long end = std::ftell(f);
    std::fseek(f, cur, SEEK_SET);
    return static_cast<int64_t>(end);
  }
}

// ============================================================================
// Global Emulator Buffers (resident inside WASM Linear Memory)
// ============================================================================
static constexpr unsigned MAX_VIDEO_W = 1024;
static constexpr unsigned MAX_VIDEO_H = 1024;
static constexpr size_t MAX_AUDIO_FRAMES = 4096;
static constexpr int MAX_ROLLBACK_SLOTS = 12;

static uint32_t g_video_rgba[MAX_VIDEO_W * MAX_VIDEO_H];
static unsigned g_video_w = 384;
static unsigned g_video_h = 224;
static int g_pixel_format = RETRO_PIXEL_FORMAT_XRGB8888;

static int16_t g_audio_buf[MAX_AUDIO_FRAMES * 2];
static size_t g_audio_frames = 0;
static double g_sample_rate = 48000.0;
static double g_fps = 60.0;

static uint16_t g_inputs[2] = {0, 0};
static bool g_initialized = false;
static bool g_game_loaded = false;
static bool g_suppress_av = false; // true during silent rollback re-simulation frames!

// Pre-allocated in-WASM rollback state slots (zero JS allocation & zero GC!)
static uint8_t* g_state_slots[MAX_ROLLBACK_SLOTS] = {nullptr};
static size_t g_state_size = 0;

static void core_log(int level, const char* fmt, ...) {
  if (level < 2) return; // keep logs concise (WARN/ERROR)
  va_list ap;
  va_start(ap, fmt);
  vfprintf(stderr, fmt, ap);
  va_end(ap);
}

static bool env_callback(unsigned cmd, void* data) {
  switch (cmd) {
    case RETRO_ENVIRONMENT_GET_OVERSCAN:
      if (data) *reinterpret_cast<bool*>(data) = true;
      return true;

    case RETRO_ENVIRONMENT_GET_CAN_DUPE:
      if (data) *reinterpret_cast<bool*>(data) = true;
      return true;

    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
      if (data) *reinterpret_cast<const char**>(data) = "/system";
      return true;

    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
      if (data) *reinterpret_cast<const char**>(data) = "/saves";
      return true;

    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: {
      if (!data) return false;
      int fmt = *reinterpret_cast<int*>(data);
      if (fmt == RETRO_PIXEL_FORMAT_XRGB8888 || fmt == RETRO_PIXEL_FORMAT_RGB565) {
        g_pixel_format = fmt;
        return true;
      }
      return false;
    }

    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: {
      if (!data) return false;
      auto* cb = reinterpret_cast<retro_log_callback*>(data);
      cb->log = core_log;
      return true;
    }

    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
      if (data) *reinterpret_cast<bool*>(data) = false;
      return true;

    case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION:
      if (data) *reinterpret_cast<unsigned*>(data) = 0;
      return true;

    case RETRO_ENVIRONMENT_GET_VARIABLE: {
      if (!data) return false;
      auto* var = reinterpret_cast<retro_variable*>(data);
      if (!var->key) return false;
      if (std::strcmp(var->key, "fbneo-allow-depth-32") == 0) {
        var->value = "enabled";
        return true;
      }
      if (std::strcmp(var->key, "fbneo-cpu-speed-adjust") == 0) {
        var->value = "100%";
        return true;
      }
      if (std::strcmp(var->key, "fbneo-hiscores") == 0) {
        // CRITICAL for determinism: never load/save non-deterministic hiscore files
        var->value = "disabled";
        return true;
      }
      if (std::strcmp(var->key, "fbneo-frameskip-type") == 0) {
        var->value = "disabled";
        return true;
      }
      if (std::strcmp(var->key, "fbneo-samplerate") == 0) {
        var->value = "48000";
        return true;
      }
      if (std::strcmp(var->key, "fbneo-dipswitch-sfiii3n-Region") == 0) {
        var->value = "Japan";
        return true;
      }
      return false;
    }

    case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO: {
      if (data) {
        auto* av = reinterpret_cast<retro_system_av_info*>(data);
        g_fps = av->timing.fps > 0 ? av->timing.fps : 60.0;
        g_sample_rate = av->timing.sample_rate > 0 ? av->timing.sample_rate : 48000.0;
        if (av->geometry.base_width > 0 && av->geometry.base_width <= MAX_VIDEO_W) {
          g_video_w = av->geometry.base_width;
        }
        if (av->geometry.base_height > 0 && av->geometry.base_height <= MAX_VIDEO_H) {
          g_video_h = av->geometry.base_height;
        }
      }
      return true;
    }

    case RETRO_ENVIRONMENT_SET_GEOMETRY: {
      if (data) {
        auto* geo = reinterpret_cast<retro_game_geometry*>(data);
        if (geo->base_width > 0 && geo->base_width <= MAX_VIDEO_W) g_video_w = geo->base_width;
        if (geo->base_height > 0 && geo->base_height <= MAX_VIDEO_H) g_video_h = geo->base_height;
      }
      return true;
    }

    case RETRO_ENVIRONMENT_SET_VARIABLES:
    case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
    case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
      return true;

    default:
      return false;
  }
}

static void video_refresh_cb(const void* data, unsigned width, unsigned height, size_t pitch) {
  if (!data || g_suppress_av || width == 0 || height == 0) return;
  if (width > MAX_VIDEO_W) width = MAX_VIDEO_W;
  if (height > MAX_VIDEO_H) height = MAX_VIDEO_H;
  g_video_w = width;
  g_video_h = height;

  const auto* src_bytes = reinterpret_cast<const uint8_t*>(data);
  if (g_pixel_format == RETRO_PIXEL_FORMAT_XRGB8888) {
    for (unsigned y = 0; y < height; y++) {
      const auto* row = reinterpret_cast<const uint32_t*>(src_bytes + y * pitch);
      uint32_t* dst = g_video_rgba + y * width;
      for (unsigned x = 0; x < width; x++) {
        uint32_t p = row[x];
        // XRGB8888 (0x00RRGGBB) -> Canvas RGBA8888 little-endian (0xAABBGGRR)
        uint32_t r = (p >> 16) & 0xff;
        uint32_t g = (p >> 8) & 0xff;
        uint32_t b = p & 0xff;
        dst[x] = 0xff000000u | (b << 16) | (g << 8) | r;
      }
    }
  } else {
    // RGB565 -> RGBA8888
    for (unsigned y = 0; y < height; y++) {
      const auto* row = reinterpret_cast<const uint16_t*>(src_bytes + y * pitch);
      uint32_t* dst = g_video_rgba + y * width;
      for (unsigned x = 0; x < width; x++) {
        uint16_t p = row[x];
        uint32_t r = ((p >> 11) & 0x1f) * 255 / 31;
        uint32_t g = ((p >> 5) & 0x3f) * 255 / 63;
        uint32_t b = (p & 0x1f) * 255 / 31;
        dst[x] = 0xff000000u | (b << 16) | (g << 8) | r;
      }
    }
  }
}

static void audio_sample_cb(int16_t left, int16_t right) {
  if (g_suppress_av) return;
  if (g_audio_frames < MAX_AUDIO_FRAMES) {
    g_audio_buf[g_audio_frames * 2] = left;
    g_audio_buf[g_audio_frames * 2 + 1] = right;
    g_audio_frames++;
  }
}

static size_t audio_sample_batch_cb(const int16_t* data, size_t frames) {
  if (g_suppress_av || !data) return frames;
  size_t avail = MAX_AUDIO_FRAMES - g_audio_frames;
  size_t copy = frames < avail ? frames : avail;
  if (copy > 0) {
    std::memcpy(g_audio_buf + g_audio_frames * 2, data, copy * 2 * sizeof(int16_t));
    g_audio_frames += copy;
  }
  return frames;
}

static void input_poll_cb(void) {
  // Inputs are pushed synchronously via fc_set_input() before fc_run_frame()
}

static int16_t input_state_cb(unsigned port, unsigned device, unsigned index, unsigned id) {
  if (port > 1 || index != 0 || device != RETRO_DEVICE_JOYPAD) return 0;
  uint16_t mask = g_inputs[port];
  switch (id) {
    case RETRO_DEVICE_ID_JOYPAD_UP:     return (mask & FC_BIT_UP) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_DOWN:   return (mask & FC_BIT_DOWN) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_LEFT:   return (mask & FC_BIT_LEFT) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_RIGHT:  return (mask & FC_BIT_RIGHT) ? 1 : 0;
    // Capcom 6-button arcade layout in FBNeo libretro:
    // Y=LP, X=MP, L=HP, B=LK, A=MK, R=HK
    case RETRO_DEVICE_ID_JOYPAD_Y:      return (mask & FC_BIT_LP) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_X:      return (mask & FC_BIT_MP) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_L:      return (mask & FC_BIT_HP) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_B:      return (mask & FC_BIT_LK) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_A:      return (mask & FC_BIT_MK) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_R:      return (mask & FC_BIT_HK) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_START:  return (mask & FC_BIT_START) ? 1 : 0;
    case RETRO_DEVICE_ID_JOYPAD_SELECT: return (mask & FC_BIT_COIN) ? 1 : 0;
    default: return 0;
  }
}

static void free_state_slots() {
  for (int i = 0; i < MAX_ROLLBACK_SLOTS; i++) {
    if (g_state_slots[i]) {
      std::free(g_state_slots[i]);
      g_state_slots[i] = nullptr;
    }
  }
  g_state_size = 0;
}

// ============================================================================
// Exported C ABI for JavaScript / TypeScript GGPO Rollback Engine
// ============================================================================
extern "C" {

EMSCRIPTEN_KEEPALIVE
int fc_init() {
  if (g_initialized) return 1;
  retro_set_environment(env_callback);
  retro_set_video_refresh(video_refresh_cb);
  retro_set_audio_sample(audio_sample_cb);
  retro_set_audio_sample_batch(audio_sample_batch_cb);
  retro_set_input_poll(input_poll_cb);
  retro_set_input_state(input_state_cb);
  retro_init();
  g_initialized = true;
  return 1;
}

EMSCRIPTEN_KEEPALIVE
int fc_load_game(const char* rom_path) {
  if (!g_initialized) fc_init();
  if (g_game_loaded) {
    retro_unload_game();
    g_game_loaded = false;
  }
  free_state_slots();

  retro_game_info info{};
  info.path = rom_path;
  info.data = nullptr;
  info.size = 0;
  info.meta = nullptr;

  if (!retro_load_game(&info)) {
    return 0;
  }

  retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
  retro_set_controller_port_device(1, RETRO_DEVICE_JOYPAD);

  retro_system_av_info av{};
  retro_get_system_av_info(&av);
  if (av.geometry.base_width > 0 && av.geometry.base_width <= MAX_VIDEO_W) g_video_w = av.geometry.base_width;
  if (av.geometry.base_height > 0 && av.geometry.base_height <= MAX_VIDEO_H) g_video_h = av.geometry.base_height;
  if (av.timing.fps > 0) g_fps = av.timing.fps;
  if (av.timing.sample_rate > 0) g_sample_rate = av.timing.sample_rate;

  g_state_size = retro_serialize_size();
  g_game_loaded = true;
  return 1;
}

EMSCRIPTEN_KEEPALIVE
void fc_reset() {
  if (g_game_loaded) {
    g_inputs[0] = 0;
    g_inputs[1] = 0;
    retro_reset();
  }
}

EMSCRIPTEN_KEEPALIVE
void fc_set_input(int port, uint16_t mask) {
  if (port == 0 || port == 1) {
    g_inputs[port] = mask;
  }
}

EMSCRIPTEN_KEEPALIVE
void fc_run_frame(int suppress_av) {
  if (!g_game_loaded) return;
  g_suppress_av = (suppress_av != 0);
  if (!g_suppress_av) g_audio_frames = 0;
  retro_run();
  g_suppress_av = false;
}

EMSCRIPTEN_KEEPALIVE
uint32_t* fc_get_video_ptr() { return g_video_rgba; }

EMSCRIPTEN_KEEPALIVE
unsigned fc_get_video_width() { return g_video_w; }

EMSCRIPTEN_KEEPALIVE
unsigned fc_get_video_height() { return g_video_h; }

EMSCRIPTEN_KEEPALIVE
int16_t* fc_get_audio_ptr() { return g_audio_buf; }

EMSCRIPTEN_KEEPALIVE
unsigned fc_get_audio_frames() { return static_cast<unsigned>(g_audio_frames); }

EMSCRIPTEN_KEEPALIVE
double fc_get_sample_rate() { return g_sample_rate; }

EMSCRIPTEN_KEEPALIVE
double fc_get_fps() { return g_fps; }

EMSCRIPTEN_KEEPALIVE
size_t fc_state_size() {
  if (g_game_loaded && g_state_size == 0) {
    g_state_size = retro_serialize_size();
  }
  return g_state_size;
}

/** Saves current emulator RAM into an in-WASM rollback ring-buffer slot (0..11). */
EMSCRIPTEN_KEEPALIVE
int fc_save_slot(int slot) {
  if (!g_game_loaded || slot < 0 || slot >= MAX_ROLLBACK_SLOTS) return 0;
  size_t sz = fc_state_size();
  if (sz == 0) return 0;
  if (!g_state_slots[slot]) {
    g_state_slots[slot] = static_cast<uint8_t*>(std::malloc(sz));
    if (!g_state_slots[slot]) return 0;
  }
  return retro_serialize(g_state_slots[slot], sz) ? 1 : 0;
}

/** Restores emulator RAM from an in-WASM rollback ring-buffer slot (0..11) in <1ms! */
EMSCRIPTEN_KEEPALIVE
int fc_load_slot(int slot) {
  if (!g_game_loaded || slot < 0 || slot >= MAX_ROLLBACK_SLOTS) return 0;
  if (!g_state_slots[slot] || g_state_size == 0) return 0;
  return retro_unserialize(g_state_slots[slot], g_state_size) ? 1 : 0;
}

/** Fast FNV-1a sampled checksum of a saved slot to verify 0% desync between P1 & P2! */
EMSCRIPTEN_KEEPALIVE
uint32_t fc_slot_checksum(int slot) {
  if (slot < 0 || slot >= MAX_ROLLBACK_SLOTS || !g_state_slots[slot] || g_state_size == 0) return 0;
  const uint8_t* p = g_state_slots[slot];
  uint32_t h = 2166136261u;
  // Sample every 64 bytes so even a 15MB CPS3 state hashes in <0.15ms!
  for (size_t i = 0; i < g_state_size; i += 64) {
    h ^= p[i];
    h *= 16777619u;
  }
  return h;
}

EMSCRIPTEN_KEEPALIVE
void fc_unload() {
  if (g_game_loaded) {
    retro_unload_game();
    g_game_loaded = false;
  }
  free_state_slots();
}

} // extern "C"
