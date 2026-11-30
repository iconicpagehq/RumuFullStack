import React, { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSocialInbox } from '../hooks/useSocialInbox'
import { ConversationList } from '../components/ConversationList'
import { MessageThread } from '../components/MessageThread'
import { PageHeader } from '@/components/shared/PageHeader'
import { socialService } from '../services/socialService'
import { toast } from 'react-hot-toast'

export default function SocialInbox() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialPlatform = searchParams.get('platform') || 'all'
  const [platformFilter, setPlatformFilter] = useState(initialPlatform)
  const [searchQuery, setSearchQuery] = useState('')
  const targetPhone = searchParams.get('phone')
  const targetLeadName = searchParams.get('name')
  const createdRef = useRef(false)

  useEffect(() => {
    const param = searchParams.get('platform')
    if (param && ['all', 'facebook', 'instagram', 'whatsapp'].includes(param)) {
      setPlatformFilter(param)
      setFilters((prev) => ({
        ...prev,
        platform: param === 'all' ? undefined : param,
      }))
    }
  }, [searchParams])

  const initialFilters = {
    platform: platformFilter === 'all' ? undefined : platformFilter,
    search: searchQuery || undefined,
  }

  const {
    conversations,
    isConversationsLoading,
    refetchConversations,
    selectedConversationId,
    setSelectedConversationId,
    currentThread,
    isThreadLoading,
    filters,
    setFilters,
    sendMessage,
    isSending,
    updateConversation,
  } = useSocialInbox(initialFilters)

  // Auto-select conversation matching phone from query parameters or default to first conversation
  useEffect(() => {
    if (!conversations || conversations.length === 0) return

    if (targetPhone) {
      const cleanTarget = String(targetPhone).replace(/\D/g, '')
      const last10 = cleanTarget.slice(-10)
      const matched = conversations.find((c) => {
        const cPhone = String(c.participant_id || '').replace(/\D/g, '')
        return cPhone.endsWith(last10) || last10.endsWith(cPhone)
      })
      if (matched) {
        if (selectedConversationId !== matched.id) {
          setSelectedConversationId(matched.id)
        }
        return
      }
      return
    }

    // Default to first conversation if none selected and no specific phone was targeted
    if (!selectedConversationId && !targetPhone && conversations[0]) {
      setSelectedConversationId(conversations[0].id)
    }
  }, [conversations, targetPhone, selectedConversationId, setSelectedConversationId])

  // If a phone was specified but not found in conversations list, auto create/fetch it
  useEffect(() => {
    if (!targetPhone || isConversationsLoading || createdRef.current) return
    const cleanTarget = String(targetPhone).replace(/\D/g, '')
    const last10 = cleanTarget.slice(-10)
    const exists = conversations?.some((c) => {
      const cPhone = String(c.participant_id || '').replace(/\D/g, '')
      return cPhone.endsWith(last10) || last10.endsWith(cPhone)
    })

    if (!exists) {
      createdRef.current = true
      socialService
        .findOrCreateConversation({
          platform: 'whatsapp',
          phone: cleanTarget,
          name: targetLeadName,
        })
        .then((res) => {
          const convId = res?.data?.id || res?.id
          if (convId) {
            setSelectedConversationId(convId)
            refetchConversations?.()
          }
        })
        .catch(() => {
          if (!selectedConversationId && conversations?.[0]) {
            setSelectedConversationId(conversations[0].id)
          }
        })
    }
  }, [targetPhone, targetLeadName, conversations, isConversationsLoading, setSelectedConversationId, refetchConversations])

  const handleFilterChange = (platform) => {
    setPlatformFilter(platform)
    setFilters((prev) => ({
      ...prev,
      platform: platform === 'all' ? undefined : platform,
    }))
  }

  const handleSearchChange = (query) => {
    setSearchQuery(query)
    setFilters((prev) => ({
      ...prev,
      search: query || undefined,
    }))
  }

  const handleSendMessage = async (convId, text) => {
    try {
      await sendMessage({ conversationId: convId, message: text })
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to send message.')
    }
  }

  const handleUpdateNotes = async (convId, data) => {
    try {
      await updateConversation({ conversationId: convId, data })
      toast.success('Internal notes updated.')
    } catch (err) {
      toast.error('Failed to update notes.')
    }
  }

  return (
    <div className="space-y-4 flex flex-col h-[calc(100vh-140px)]">
      <PageHeader
        title="Unified Social Inbox"
        description="Consolidated customer messaging across Facebook Messenger, Instagram Direct, and WhatsApp Business."
      />

      <div className="flex-1 min-h-0 bg-white rounded-xl border border-slate-200 overflow-hidden flex shadow-sm">
        {/* Left pane: Conversation List */}
        <div className="w-80 md:w-96 flex-shrink-0 h-full">
          <ConversationList
            conversations={conversations}
            selectedId={selectedConversationId}
            onSelect={setSelectedConversationId}
            platformFilter={platformFilter}
            onFilterChange={handleFilterChange}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
            isLoading={isConversationsLoading}
          />
        </div>

        {/* Right pane: Message Thread */}
        <div className="flex-1 h-full min-w-0">
          <MessageThread
            conversation={currentThread?.conversation}
            messages={currentThread?.messages || []}
            isLoading={isThreadLoading}
            onSendMessage={handleSendMessage}
            isSending={isSending}
            onUpdateNotes={handleUpdateNotes}
          />
        </div>
      </div>
    </div>
  )
}

