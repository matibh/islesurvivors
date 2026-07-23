import re

with open('App.jsx', 'r', encoding='utf-8') as f:
    content = f.read()

# 1. Eq-slot
content = content.replace(
    "className={'inv-grid-slot eq-slot ' + (item ? 'has-item' : 'empty')}",
    "className={'inv-grid-slot eq-slot ' + (item ? 'has-item' : 'empty')}\n                            data-slot-type={slot}\n                            data-slot-index={"null"}"
)
content = content.replace(
    "onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: slot, index: null }))}",
    "onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: slot, index: null }))}\n                                onTouchStart={(e) => handleTouchStart(e, item, slot, null)}"
)

# 2. Crafting
content = content.replace(
    "key={'craft_'+idx} \n                              className={"inv-grid-slot"}",
    "key={'craft_'+idx} \n                              className={"inv-grid-slot"}\n                              data-slot-type={"crafting"}\n                              data-slot-index={idx}"
)
content = content.replace(
    "onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'crafting', index: idx }))}",
    "onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'crafting', index: idx }))}\n                                  onTouchStart={(e) => handleTouchStart(e, item, 'crafting', idx)}"
)

# 3. Backpack
content = content.replace(
    "key={'bp_'+idx} \n                          className={"inv-grid-slot"}",
    "key={'bp_'+idx} \n                          className={"inv-grid-slot"}\n                          data-slot-type={"backpack"}\n                          data-slot-index={idx}"
)
content = content.replace(
    "onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'backpack', index: idx }))}",
    "onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'backpack', index: idx }))}\n                              onTouchStart={(e) => handleTouchStart(e, item, 'backpack', idx)}"
)

# 4. Ghost Drag
ghost_html = '''
      {ghostDrag && (
        <div style={{
          position: 'fixed',
          left: ghostDrag.x - 20,
          top: ghostDrag.y - 20,
          pointerEvents: 'none',
          zIndex: 9999,
          width: 40,
          height: 40,
          background: 'rgba(0,0,0,0.5)',
          border: '1px solid #fb923c',
          borderRadius: 4,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'white',
          fontSize: '12px'
        }}>
          {(ghostDrag.item.id === 'ore1' || ghostDrag.item.id === 'ore2') ? (
            <img src={/sprites/.png} style={{ width: 32, height: 32, imageRendering: 'pixelated' }} />
          ) : (
            <span>{ghostDrag.item.name.substring(0,8)}</span>
          )}
        </div>
      )}
'''
content = content.replace(
    "{/*  CHAT GLOBAL  */}",
    ghost_html + "\n      {/*  CHAT GLOBAL  */}"
)

with open('App.jsx', 'w', encoding='utf-8') as f:
    f.write(content)

print("Patch applied!")
